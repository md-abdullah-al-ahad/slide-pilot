"""Previous-year examination practice, topic drills, and targeted practice sets."""

from collections import defaultdict
from datetime import datetime
from uuid import uuid4

from app.final_exam.models import AnalysisResult, Paper, Question
from app.final_exam.text import stable_id
from app.simulation.models import (
    ExamQuestion,
    ExamSectionSpec,
    ExamSubpart,
    GeneratedExam,
    PracticeRequest,
    ValidationCheck,
    ValidationReport,
)


def to_exam_question(
    question: Question,
    paper: Paper | None,
    children: dict[str, list[Question]],
    section_id: str,
    *,
    label_override: str | None = None,
    compulsory: bool = False,
) -> ExamQuestion:
    """Convert an extracted Question (and its subparts) into an ExamQuestion preserving wording and sources."""
    direct = children.get(question.id, [])
    subparts = [
        ExamSubpart(
            id=sub.id,
            label=sub.label,
            text=sub.text,
            marks=sub.marks,
            kind=sub.kind,
            modality=sub.modality,
            topic_ids=list(sub.topic_ids),
            sources=list(sub.sources),
            visual_sources=list(sub.visual_sources),
        )
        for sub in direct
    ]
    marks = question.marks
    if marks is None and direct and all(sub.marks is not None for sub in direct):
        marks = round(sum(sub.marks or 0.0 for sub in direct), 2)
    topic_ids = list(dict.fromkeys(
        question.topic_ids + [tid for sub in direct for tid in sub.topic_ids]
    ))
    sources = list(question.sources)
    visuals = list(question.visual_sources)
    for sub in direct:
        for ref in sub.sources:
            if ref not in sources:
                sources.append(ref)
        for ref in sub.visual_sources:
            if ref not in visuals:
                visuals.append(ref)
    paper_tag = " ".join(
        part for part in (
            str(paper.year) if paper and paper.year else None,
            paper.session if paper and paper.session else None,
            paper.course_code if paper and paper.course_code else None,
        ) if part
    ) or "Past paper"
    return ExamQuestion(
        id=stable_id("eq", question.id, label_override or question.label),
        section_id=section_id,
        label=label_override or question.label,
        text=question.text,
        marks=marks,
        compulsory=compulsory,
        kind=question.kind if question.kind != "other" else (direct[0].kind if direct else "other"),
        modality=question.modality,
        topic_ids=topic_ids,
        family_id=question.family_id,
        origin="historical",
        origin_label=f"{paper_tag} · Q{question.label}",
        source_question_id=question.id,
        subparts=subparts,
        sources=sources,
        visual_sources=visuals,
    )


def _children_map(questions: list[Question]) -> dict[str, list[Question]]:
    children: dict[str, list[Question]] = defaultdict(list)
    for q in questions:
        if q.parent_id:
            children[q.parent_id].append(q)
    return children


def _eligible_roots(analysis: AnalysisResult) -> list[tuple[Question, Paper]]:
    papers = {p.id: p for p in analysis.papers}
    children = _children_map(analysis.questions)
    roots: list[tuple[Question, Paper]] = []
    for q in analysis.questions:
        if q.parent_id is not None:
            continue
        paper = papers.get(q.paper_id)
        if not paper or paper.duplicate_of:
            continue
        direct = children.get(q.id, [])
        topics = set(q.topic_ids) | {tid for sub in direct for tid in sub.topic_ids}
        if not topics and q.relevance == "outside":
            continue
        roots.append((q, paper))
    return roots


def build_practice_set(
    analysis: AnalysisResult,
    analysis_id: str,
    request: PracticeRequest,
    weak_topic_ids: set[str],
    now: datetime,
) -> GeneratedExam:
    """Create a source-preserving practice session from original past papers or targeted slices."""
    papers = {p.id: p for p in analysis.papers}
    children = _children_map(analysis.questions)
    assessments = {a.topic_id: a.preparation_priority for a in analysis.topic_assessments}
    topics_by_id = {t.id: t for t in analysis.topics}
    families_by_id = {f.id: f for f in analysis.families}

    if request.kind == "original_paper":
        if not request.paper_id or request.paper_id not in papers:
            raise ValueError("Choose a valid past examination paper from this analysis.")
        paper = papers[request.paper_id]
        items = [q for q in analysis.questions if q.paper_id == paper.id]
        roots = [q for q in items if q.parent_id is None]
        if not roots:
            raise ValueError("The selected paper has no extracted questions.")

        sections: list[ExamSectionSpec] = []
        if paper.sections:
            for sec in paper.sections:
                sec_roots = [q for q in roots if q.section_id == sec.id]
                if not sec_roots:
                    continue
                compulsory_set = set(sec.rule.compulsory)
                req_count = len(sec_roots) if sec.rule.mode == "all" else (sec.rule.required or len(sec_roots))
                mode = "all" if req_count == len(sec_roots) and sec.rule.mode == "all" else ("choose" if sec.rule.mode == "choose" else "all")
                eqs = [
                    to_exam_question(q, paper, children, sec.id, compulsory=(mode == "all" or q.label in compulsory_set or bool(q.compulsory)))
                    for q in sec_roots
                ]
                sections.append(ExamSectionSpec(
                    id=sec.id,
                    title=sec.title,
                    selection_mode=mode,
                    required_count=min(req_count, len(eqs)),
                    compulsory_labels=[q.label for q in eqs if q.compulsory],
                    required_marks=None,
                    questions=eqs,
                ))
        else:
            compulsory_set = set(paper.rule.compulsory)
            req_count = len(roots) if paper.rule.mode == "all" else (paper.rule.required or len(roots))
            mode = "choose" if paper.rule.mode == "choose" else "all"
            eqs = [
                to_exam_question(q, paper, children, "sec-1", compulsory=(mode == "all" or q.label in compulsory_set or bool(q.compulsory)))
                for q in roots
            ]
            sections.append(ExamSectionSpec(
                id="sec-1",
                title="Questions",
                selection_mode=mode,
                required_count=min(req_count, len(eqs)),
                compulsory_labels=[q.label for q in eqs if q.compulsory],
                required_marks=paper.total_marks,
                questions=eqs,
            ))
        label = " ".join(str(x) for x in (paper.year, paper.session, paper.course_code) if x) or paper.id
        return GeneratedExam(
            id=uuid4().hex,
            analysis_id=analysis_id,
            mode="original_paper",
            title=f"Original Past Paper · {label}",
            duration_minutes=request.duration_minutes or paper.duration_minutes,
            total_marks=paper.total_marks,
            is_mock=False,
            contains_ai_questions=False,
            disclaimer="Original past examination paper preserving exact extracted wording, marks, visual pages, and source links.",
            sections=sections,
            validation=ValidationReport(
                valid=True,
                checks=[ValidationCheck(name="original_paper_preservation", passed=True, detail="Preserved original paper wording and sources.")],
            ),
            created_at=now,
        )

    roots = _eligible_roots(analysis)
    selected: list[tuple[Question, Paper]] = []
    mode_map = {
        "topic": "topic_practice",
        "family": "family_practice",
        "weak_topics": "weak_topics_practice",
        "high_priority": "high_priority_practice",
        "mixed": "mixed_practice",
    }

    if request.kind == "topic":
        if not request.topic_ids or not set(request.topic_ids) <= topics_by_id.keys():
            raise ValueError("Choose at least one valid current syllabus topic.")
        wanted = set(request.topic_ids)
        # Include child subtopics too
        changed = True
        while changed:
            changed = False
            for t in analysis.topics:
                if t.parent_id in wanted and t.id not in wanted:
                    wanted.add(t.id)
                    changed = True
        selected = [
            (q, p) for q, p in roots
            if (set(q.topic_ids) | {tid for sub in children.get(q.id, []) for tid in sub.topic_ids}) & wanted
        ]
        title = "Topic Practice · " + ", ".join(topics_by_id[tid].title for tid in request.topic_ids[:3])
    elif request.kind == "family":
        if not request.family_id or request.family_id not in families_by_id:
            raise ValueError("Choose a valid recurring question family.")
        family = families_by_id[request.family_id]
        member_ids = {m.question_id for m in family.members}
        # Include leaf or its root
        selected = [
            (q, p) for q, p in roots
            if q.id in member_ids or q.family_id == family.id or any(sub.id in member_ids or sub.family_id == family.id for sub in children.get(q.id, []))
        ]
        title = f"Family Practice · {family.title[:60]}"
    elif request.kind == "weak_topics":
        target = weak_topic_ids & topics_by_id.keys()
        if not target:
            # Fallback to lowest-assessed preparation levels in analysis
            target = {tid for tid, lvl in analysis.preparation.items() if lvl <= 2 and tid in topics_by_id}
        if not target:
            raise ValueError("No weak topics have been recorded yet. Log topic confidence, roadmap attempts, or post-exam reviews first.")
        selected = [
            (q, p) for q, p in roots
            if (set(q.topic_ids) | {tid for sub in children.get(q.id, []) for tid in sub.topic_ids}) & target
        ]
        title = "Weak Topics Practice"
    elif request.kind == "high_priority":
        top_ids = {a.topic_id for a in sorted(analysis.topic_assessments, key=lambda x: -x.preparation_priority)[:max(1, len(analysis.topic_assessments) // 2)]}
        selected = [
            (q, p) for q, p in roots
            if (set(q.topic_ids) | {tid for sub in children.get(q.id, []) for tid in sub.topic_ids}) & top_ids
        ]
        title = "High-Priority Concepts Practice"
    else:  # mixed
        selected = roots
        title = f"Mixed-Topic Practice ({analysis.syllabus_title})"

    if not selected:
        raise ValueError("No eligible source-linked past questions match the selected practice filter.")

    selected.sort(key=lambda pair: (
        -max((assessments.get(tid, 0.0) for tid in pair[0].topic_ids), default=0.0),
        -(pair[1].year or 0),
        pair[0].id,
    ))
    chosen = selected[:request.limit]
    questions = [
        to_exam_question(q, p, children, "sec-practice", label_override=str(idx), compulsory=False)
        for idx, (q, p) in enumerate(chosen, 1)
    ]
    total = round(sum(q.marks for q in questions if q.marks is not None), 2) if all(q.marks is not None for q in questions) else None
    return GeneratedExam(
        id=uuid4().hex,
        analysis_id=analysis_id,
        mode=mode_map[request.kind],
        title=title,
        duration_minutes=request.duration_minutes or max(15, len(questions) * 12),
        total_marks=total if total and total > 0 else None,
        is_mock=False,
        contains_ai_questions=False,
        disclaimer="Targeted practice set built from verified past examination questions with original wording and source citations.",
        sections=[ExamSectionSpec(
            id="sec-practice",
            title="Practice Questions",
            selection_mode="all",
            required_count=len(questions),
            compulsory_labels=[],
            required_marks=total if total and total > 0 else None,
            questions=questions,
        )],
        validation=ValidationReport(
            valid=True,
            checks=[ValidationCheck(name="practice_set_grounding", passed=True, detail=f"{len(questions)} verified historical questions selected.")],
        ),
        created_at=now,
    )
