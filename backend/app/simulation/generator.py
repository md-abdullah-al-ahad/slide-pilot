"""Evidence-based Historical Mock and grounded AI-Generated Mock construction."""

from collections import Counter, defaultdict
from datetime import datetime
from difflib import SequenceMatcher
from uuid import uuid4

from pydantic import Field

from app.final_exam.adapters import ModelAssistant
from app.final_exam.models import AnalysisResult, Paper, Question, QuestionKind, Record, Source
from app.final_exam.text import normalized, stable_id
from app.simulation.models import (
    BlueprintSlot,
    ExamBlueprint,
    ExamQuestion,
    ExamSectionSpec,
    ExamSubpart,
    GeneratedExam,
    ValidationCheck,
    ValidationReport,
)
from app.simulation.practice import to_exam_question
from app.simulation.validator import validate_exam


class _GeneratedSubpart(Record):
    label: str = Field(min_length=1, max_length=20)
    text: str = Field(min_length=12, max_length=4000)
    marks: float = Field(gt=0, le=500)
    kind: QuestionKind
    topic_id: str


class _GeneratedSlotItem(Record):
    section_id: str
    slot_label: str
    text: str = Field(min_length=20, max_length=6000)
    marks: float = Field(gt=0, le=1000)
    kind: QuestionKind
    modality: str = Field(pattern=r"^(theory|numerical|mixed|unknown)$")
    topic_ids: list[str] = Field(min_length=1, max_length=6)
    source_ids: list[int] = Field(min_length=1, max_length=4)
    subparts: list[_GeneratedSubpart] = Field(default_factory=list, max_length=10)


class _AiMockDraft(Record):
    items: list[_GeneratedSlotItem] = Field(min_length=1, max_length=60)


def _question_topics(question: Question, children: dict[str, list[Question]]) -> set[str]:
    return set(question.topic_ids) | {tid for sub in children.get(question.id, []) for tid in sub.topic_ids}


def _question_marks(question: Question, children: dict[str, list[Question]]) -> float | None:
    if question.marks is not None:
        return question.marks
    direct = children.get(question.id, [])
    if direct and all(sub.marks is not None for sub in direct):
        return round(sum(sub.marks or 0.0 for sub in direct), 2)
    return None


def _is_near_duplicate(text: str, chosen_texts: list[str]) -> bool:
    norm = normalized(text)
    if not norm:
        return True
    for other in chosen_texts:
        norm_other = normalized(other)
        if norm == norm_other or SequenceMatcher(None, norm[:800], norm_other[:800]).ratio() >= 0.85:
            return True
    return False


def _historical_candidates(analysis: AnalysisResult) -> list[tuple[Question, Paper, float, set[str]]]:
    papers = {p.id: p for p in analysis.papers}
    children: dict[str, list[Question]] = defaultdict(list)
    for q in analysis.questions:
        if q.parent_id:
            children[q.parent_id].append(q)
    valid_topics = {t.id for t in analysis.topics}
    candidates: list[tuple[Question, Paper, float, set[str]]] = []
    for q in analysis.questions:
        if q.parent_id is not None:
            continue
        paper = papers.get(q.paper_id)
        if not paper or paper.duplicate_of or not paper.complete:
            continue
        topics = _question_topics(q, children) & valid_topics
        if not topics or q.relevance == "outside":
            continue
        marks = _question_marks(q, children)
        if marks is None or marks <= 0:
            continue
        # Ensure subparts all have verified marks if present
        direct = children.get(q.id, [])
        if direct and any(sub.marks is None or sub.marks <= 0 for sub in direct):
            continue
        candidates.append((q, paper, marks, topics))
    return candidates


def _slot_score(
    q: Question,
    paper: Paper,
    topics: set[str],
    slot: BlueprintSlot,
    used_topics: Counter[str],
    used_families: set[str],
    weak_topics: set[str],
    priorities: dict[str, float],
) -> tuple:
    topic_overlap = len(topics & set(slot.preferred_topic_ids)) if slot.preferred_topic_ids else 0
    uncovered = sum(1 for tid in topics if used_topics[tid] == 0)
    weak_hit = 1 if (topics & weak_topics) else 0
    kind_match = 1 if (slot.preferred_kind and q.kind == slot.preferred_kind) else 0
    fresh_family = 1 if (not q.family_id or q.family_id not in used_families) else 0
    max_prio = max((priorities.get(tid, 0.0) for tid in topics), default=0.0)
    return (
        topic_overlap,
        uncovered,
        weak_hit,
        kind_match,
        fresh_family,
        max_prio,
        paper.year or 0,
        q.id,
    )


def _fallback_practice(
    analysis: AnalysisResult,
    analysis_id: str,
    blueprint: ExamBlueprint,
    failed_mode: str,
    limitation: str,
    report: ValidationReport,
    now: datetime,
) -> GeneratedExam:
    papers = {p.id: p for p in analysis.papers}
    children: dict[str, list[Question]] = defaultdict(list)
    for q in analysis.questions:
        if q.parent_id:
            children[q.parent_id].append(q)
    priorities = {a.topic_id: a.preparation_priority for a in analysis.topic_assessments}
    eligible = [
        (q, papers[q.paper_id])
        for q in analysis.questions
        if q.parent_id is None and q.paper_id in papers and not papers[q.paper_id].duplicate_of
        and (_question_topics(q, children) & {t.id for t in analysis.topics})
    ]
    eligible.sort(key=lambda pair: (
        -max((priorities.get(tid, 0.0) for tid in _question_topics(pair[0], children)), default=0.0),
        -(pair[1].year or 0),
        pair[0].id,
    ))
    chosen_questions = [
        to_exam_question(q, p, children, "sec-fallback", label_override=str(idx), compulsory=False)
        for idx, (q, p) in enumerate(eligible[:8], 1)
    ]
    if not chosen_questions:
        raise ValueError(limitation)
    return GeneratedExam(
        id=uuid4().hex,
        analysis_id=analysis_id,
        blueprint_id=blueprint.id,
        mode="practice_fallback",
        title=f"Practice Set (Mock Fallback) · {analysis.syllabus_title}",
        duration_minutes=max(15, len(chosen_questions) * 12),
        total_marks=None,
        is_mock=False,
        contains_ai_questions=False,
        disclaimer=(
            f"A valid {failed_mode.replace('_', ' ')} could not be constructed under the confirmed blueprint. "
            "This clearly labeled practice set preserves available source-linked questions instead."
        ),
        sections=[ExamSectionSpec(
            id="sec-fallback",
            title="Available Practice Questions",
            selection_mode="all",
            required_count=len(chosen_questions),
            compulsory_labels=[],
            required_marks=None,
            questions=chosen_questions,
        )],
        validation=report,
        fallback_for_mode=failed_mode,
        limitation_reason=limitation,
        created_at=now,
    )


def generate_historical_mock(
    analysis: AnalysisResult,
    analysis_id: str,
    blueprint: ExamBlueprint,
    weak_topic_ids: set[str],
    now: datetime,
    *,
    allow_practice_fallback: bool = True,
    model: ModelAssistant | None = None,
    semantic_check: bool = False,
) -> GeneratedExam:
    """Deterministically build and validate a historical-question mock exam matching the blueprint."""
    if not blueprint.confirmed or not blueprint.sections or blueprint.total_marks is None:
        limitation = (
            "The examination blueprint is unconfirmed or lacks sufficient verified structure. "
            "Confirm or adjust the blueprint before generating a mock examination."
        )
        report = ValidationReport(valid=False, errors=[limitation])
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "historical_mock", limitation, report, now)
        raise ValueError(limitation)

    candidates = _historical_candidates(analysis)
    children: dict[str, list[Question]] = defaultdict(list)
    for q in analysis.questions:
        if q.parent_id:
            children[q.parent_id].append(q)
    priorities = {a.topic_id: a.preparation_priority for a in analysis.topic_assessments}

    used_q_ids: set[str] = set()
    used_texts: list[str] = []
    used_topics: Counter[str] = Counter()
    used_families: set[str] = set()
    sections: list[ExamSectionSpec] = []
    unfilled_reasons: list[str] = []

    for sec in blueprint.sections:
        sec_questions: list[ExamQuestion] = []
        compulsory_set = set(sec.compulsory_labels)
        slots = sec.slots or [
            BlueprintSlot(
                label=f"{sec.id}-q{i}",
                marks=sec.marks_per_question,
                compulsory=(sec.selection_mode == "all" or f"{sec.id}-q{i}" in compulsory_set),
            )
            for i in range(1, sec.question_count + 1)
        ]
        for slot in slots:
            target_marks = slot.marks if slot.marks is not None else sec.marks_per_question
            matching = [
                (q, paper, marks, topics)
                for q, paper, marks, topics in candidates
                if q.id not in used_q_ids
                and (target_marks is None or round(marks, 2) == round(target_marks, 2))
                and not _is_near_duplicate(q.text, used_texts)
            ]
            if not matching:
                unfilled_reasons.append(
                    f"No non-duplicate verified historical question with {target_marks:g} marks was available for {sec.title} ({slot.label})."
                    if target_marks is not None
                    else f"No eligible historical question available for {sec.title} ({slot.label})."
                )
                continue
            best_q, best_paper, _, best_topics = max(
                matching,
                key=lambda item: _slot_score(
                    item[0], item[1], item[3], slot, used_topics, used_families, weak_topic_ids, priorities
                ),
            )
            used_q_ids.add(best_q.id)
            used_texts.append(best_q.text)
            used_topics.update(best_topics)
            if best_q.family_id:
                used_families.add(best_q.family_id)
            is_comp = slot.compulsory or slot.label in compulsory_set or sec.selection_mode == "all"
            sec_questions.append(
                to_exam_question(best_q, best_paper, children, sec.id, label_override=slot.label, compulsory=is_comp)
            )
        sections.append(ExamSectionSpec(
            id=sec.id,
            title=sec.title,
            selection_mode=sec.selection_mode,
            required_count=sec.required_count,
            compulsory_labels=[q.label for q in sec_questions if q.compulsory],
            required_marks=sec.total_required_marks,
            questions=sec_questions,
        ))

    if unfilled_reasons:
        limitation = " ".join(unfilled_reasons[:3])
        report = ValidationReport(
            valid=False,
            checks=[ValidationCheck(name="slot_satisfaction", passed=False, detail=limitation)],
            errors=unfilled_reasons,
        )
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "historical_mock", limitation, report, now)
        raise ValueError(limitation)

    report = validate_exam(sections, blueprint, analysis, model=model, semantic_check=semantic_check)
    if not report.valid:
        limitation = "; ".join(report.errors[:3])
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "historical_mock", limitation, report, now)
        raise ValueError(limitation)

    return GeneratedExam(
        id=uuid4().hex,
        analysis_id=analysis_id,
        blueprint_id=blueprint.id,
        mode="historical_mock",
        title=f"Historical Mock Exam · {analysis.syllabus_title}",
        duration_minutes=blueprint.duration_minutes,
        total_marks=blueprint.total_marks,
        is_mock=True,
        contains_ai_questions=False,
        disclaimer=(
            "Historical-question mock examination constructed from actual previous-year questions "
            "matching the confirmed blueprint. It is a practice simulation, not a prediction of upcoming questions."
        ),
        sections=sections,
        validation=report,
        created_at=now,
    )


def _grounding_sources(analysis: AnalysisResult) -> list[Source]:
    seen: set[tuple[str, int, int | None]] = set()
    ordered: list[Source] = []
    for assessment in analysis.topic_assessments:
        for match in assessment.matches:
            key = (match.source.document_id, match.source.page, match.source.first_line)
            if key not in seen and match.source.quote:
                seen.add(key)
                ordered.append(match.source)
    for topic in analysis.topics:
        key = (topic.source.document_id, topic.source.page, topic.source.first_line)
        if key not in seen:
            seen.add(key)
            ordered.append(topic.source)
    return ordered[:40]


def generate_ai_mock(
    analysis: AnalysisResult,
    analysis_id: str,
    blueprint: ExamBlueprint,
    weak_topic_ids: set[str],
    model: ModelAssistant | None,
    now: datetime,
    *,
    allow_practice_fallback: bool = True,
) -> GeneratedExam:
    """Generate and strictly validate an AI-generated mock exam grounded in syllabus, lectures, and families."""
    if not blueprint.confirmed or not blueprint.sections or blueprint.total_marks is None:
        limitation = "Confirm or adjust the examination blueprint before generating an AI mock examination."
        report = ValidationReport(valid=False, errors=[limitation])
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "ai_mock", limitation, report, now)
        raise ValueError(limitation)

    if not model or not model.provider:
        limitation = "An external semantic provider is not configured for AI-generated mock examinations. Use Historical Mock or Past-Paper Practice instead."
        report = ValidationReport(valid=False, errors=[limitation])
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "ai_mock", limitation, report, now)
        raise ValueError(limitation)

    sources = _grounding_sources(analysis)
    if not sources or not analysis.topics:
        limitation = "Insufficient grounded syllabus and material references to construct an AI mock."
        report = ValidationReport(valid=False, errors=[limitation])
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "ai_mock", limitation, report, now)
        raise ValueError(limitation)

    topic_map = {t.id: t for t in analysis.topics}
    ranked_topics = sorted(
        analysis.topic_assessments,
        key=lambda a: (a.topic_id not in weak_topic_ids, -a.preparation_priority, -a.academic_importance, a.topic_id),
    )
    slot_specs = []
    expected_pairs: set[tuple[str, str]] = set()
    for sec in blueprint.sections:
        slots = sec.slots or [
            BlueprintSlot(label=f"{sec.id}-q{i}", marks=sec.marks_per_question, compulsory=(sec.selection_mode == "all"))
            for i in range(1, sec.question_count + 1)
        ]
        for slot in slots:
            expected_pairs.add((sec.id, slot.label))
            slot_specs.append({
                "section_id": sec.id,
                "section_title": sec.title,
                "slot_label": slot.label,
                "marks": slot.marks or sec.marks_per_question,
                "compulsory": slot.compulsory,
                "preferred_topics": slot.preferred_topic_ids or [a.topic_id for a in ranked_topics[:3]],
                "preferred_kind": slot.preferred_kind,
                "subparts": [{"label": sub.label, "marks": sub.marks, "kind": sub.preferred_kind} for sub in slot.subparts],
            })

    evidence_payload = {
        "syllabus": [{"id": t.id, "title": t.title, "concept": t.concept} for t in analysis.topics[:60]],
        "grounding_sources": [
            {"source_id": idx, "quote": src.quote[:240], "page": src.page}
            for idx, src in enumerate(sources)
        ],
        "question_patterns": {
            "types": analysis.history.question_types,
            "modalities": analysis.history.modalities,
            "recurring_families": [{"title": fam.title[:140], "appearances": fam.appearances} for fam in analysis.families[:10]],
        },
        "historical_samples_do_not_copy": [q.text[:200] for q in analysis.questions[:12]],
        "blueprint_slots": slot_specs,
    }

    def accept_draft(draft: _AiMockDraft) -> bool:
        pairs = [(item.section_id, item.slot_label) for item in draft.items]
        if len(pairs) != len(expected_pairs) or set(pairs) != expected_pairs:
            return False
        for item in draft.items:
            if not set(item.topic_ids) <= topic_map.keys():
                return False
            if any(idx < 0 or idx >= len(sources) for idx in item.source_ids):
                return False
        return True

    draft = model.infer(
        "Generate novel examination questions matching every blueprint slot in blueprint_slots. "
        "Test the same underlying syllabus concepts, mathematical rigor, and recurring problem families without copying historical_samples_do_not_copy. "
        "Do NOT include worked solutions or answers. Do NOT mention figures or diagrams unless self-contained in text. "
        "Use only supplied topic_ids and zero-based source_ids from grounding_sources. Match exact slot marks and subparts.",
        evidence_payload,
        _AiMockDraft,
        accept=accept_draft,
    )

    if not draft:
        limitation = "AI mock generation failed validation or the provider was unavailable. " + " ".join(sorted(model.warnings))
        report = ValidationReport(valid=False, errors=[limitation.strip()])
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "ai_mock", limitation.strip(), report, now)
        raise ValueError(limitation.strip())

    by_slot = {(item.section_id, item.slot_label): item for item in draft.items}
    sections: list[ExamSectionSpec] = []
    for sec in blueprint.sections:
        compulsory_set = set(sec.compulsory_labels)
        slots = sec.slots or [
            BlueprintSlot(label=f"{sec.id}-q{i}", marks=sec.marks_per_question, compulsory=(sec.selection_mode == "all"))
            for i in range(1, sec.question_count + 1)
        ]
        sec_questions: list[ExamQuestion] = []
        for slot in slots:
            item = by_slot[(sec.id, slot.label)]
            q_sources = [sources[idx] for idx in dict.fromkeys(item.source_ids)]
            subparts = [
                ExamSubpart(
                    id=stable_id("aisub", analysis_id, sec.id, slot.label, sub.label),
                    label=sub.label,
                    text=sub.text,
                    marks=sub.marks,
                    kind=sub.kind,
                    modality=item.modality,
                    topic_ids=[sub.topic_id] if sub.topic_id in topic_map else item.topic_ids,
                    sources=q_sources,
                )
                for sub in item.subparts
            ]
            is_comp = slot.compulsory or slot.label in compulsory_set or sec.selection_mode == "all"
            sec_questions.append(ExamQuestion(
                id=stable_id("aiq", analysis_id, sec.id, slot.label, item.text[:80]),
                section_id=sec.id,
                label=slot.label,
                text=item.text,
                marks=slot.marks or item.marks,
                compulsory=is_comp,
                kind=item.kind,
                modality=item.modality,
                topic_ids=list(dict.fromkeys(item.topic_ids)),
                origin="ai_generated",
                origin_label="AI-generated practice question (not an exam prediction)",
                source_question_id=None,
                subparts=subparts,
                sources=q_sources,
                visual_sources=[],
            ))
        sections.append(ExamSectionSpec(
            id=sec.id,
            title=sec.title,
            selection_mode=sec.selection_mode,
            required_count=sec.required_count,
            compulsory_labels=[q.label for q in sec_questions if q.compulsory],
            required_marks=sec.total_required_marks,
            questions=sec_questions,
        ))

    report = validate_exam(sections, blueprint, analysis, model=model, semantic_check=True)
    if not report.valid:
        limitation = "Generated AI mock failed structural or semantic validation: " + "; ".join(report.errors[:3])
        if allow_practice_fallback:
            return _fallback_practice(analysis, analysis_id, blueprint, "ai_mock", limitation, report, now)
        raise ValueError(limitation)

    return GeneratedExam(
        id=uuid4().hex,
        analysis_id=analysis_id,
        blueprint_id=blueprint.id,
        mode="ai_mock",
        title=f"AI-Generated Mock Exam · {analysis.syllabus_title}",
        duration_minutes=blueprint.duration_minutes,
        total_marks=blueprint.total_marks,
        is_mock=True,
        contains_ai_questions=True,
        disclaimer=(
            "AI-generated mock examination grounded in your current syllabus, course material, and historical patterns. "
            "These questions are generated practice items and are NOT predictions of the upcoming examination."
        ),
        sections=sections,
        validation=report,
        created_at=now,
    )
