"""Post-examination self-assessment review and evidence-grounded follow-up guidance."""

from datetime import datetime

from pydantic import Field

from app.final_exam.adapters import ModelAssistant
from app.final_exam.models import AnalysisResult, Record, Source
from app.final_exam.text import normalized, phrase_in
from app.simulation.models import (
    FollowUpPractice,
    GeneratedExam,
    PostExamReview,
    QuestionReviewInput,
    ReviewSubmitRequest,
)


class _WeaknessSynthesis(Record):
    conceptual_weaknesses: list[str] = Field(min_length=1, max_length=6)
    concepts_to_revise: list[str] = Field(min_length=1, max_length=8)
    anchor: str = Field(min_length=4, max_length=240)


def build_post_exam_review(
    exam: GeneratedExam,
    analysis: AnalysisResult,
    request: ReviewSubmitRequest,
    now: datetime,
    *,
    model: ModelAssistant | None = None,
) -> PostExamReview:
    """Analyze self-reported outcomes to surface weak topics, families, and follow-up practice."""
    questions = {q.id: q for sec in exam.sections for q in sec.questions}
    topics_by_id = {t.id: t for t in analysis.topics}
    assessments = {a.topic_id: a for a in analysis.topic_assessments}
    families_by_id = {f.id: f for f in analysis.families}

    seen_q: set[str] = set()
    for item in request.outcomes:
        if item.question_id not in questions:
            raise ValueError(f"Question '{item.question_id}' does not belong to this simulation.")
        if item.question_id in seen_q:
            raise ValueError(f"Duplicate review entry for question '{item.question_id}'.")
        seen_q.add(item.question_id)
        q = questions[item.question_id]
        if item.self_assessed_marks is not None and q.marks is not None and item.self_assessed_marks > q.marks:
            raise ValueError(f"Self-assessed marks for question {q.label} cannot exceed {q.marks:g}.")
        if not set(item.weak_topic_ids) <= topics_by_id.keys():
            raise ValueError("Weak topic selections must refer to current syllabus topics.")

    solved = sum(1 for o in request.outcomes if o.outcome == "solved")
    partial = sum(1 for o in request.outcomes if o.outcome == "partial")
    stuck = sum(1 for o in request.outcomes if o.outcome == "stuck")
    unattempted = sum(1 for o in request.outcomes if o.outcome == "unattempted")

    earned_list = [o.self_assessed_marks for o in request.outcomes if o.self_assessed_marks is not None]
    self_earned = round(sum(earned_list), 2) if earned_list else None
    possible_list = [
        questions[o.question_id].marks
        for o in request.outcomes
        if o.self_assessed_marks is not None and questions[o.question_id].marks is not None
    ]
    self_possible = round(sum(possible_list), 2) if possible_list else None

    weak_topics: set[str] = set()
    weak_families: set[str] = set()
    notes: list[str] = list(request.conceptual_weaknesses)
    time_difficulty = request.time_management_difficulty

    for item in request.outcomes:
        q = questions[item.question_id]
        if item.time_difficulty:
            time_difficulty = True
        low_mark = (
            item.self_assessed_marks is not None
            and q.marks is not None
            and q.marks > 0
            and (item.self_assessed_marks / q.marks) < 0.6
        )
        if item.outcome in ("partial", "stuck") or low_mark or item.weak_topic_ids:
            weak_topics.update(item.weak_topic_ids or q.topic_ids)
            if q.family_id:
                weak_families.add(q.family_id)
        if item.weakness_note.strip():
            notes.append(f"Q{q.label}: {item.weakness_note.strip()}")

    weak_topic_ids = sorted(weak_topics & topics_by_id.keys())
    weak_family_ids = sorted(weak_families & families_by_id.keys())
    concepts_to_revise = [topics_by_id[tid].title for tid in weak_topic_ids]

    if time_difficulty and not request.time_management_note.strip():
        time_note = "Pacing difficulties reported; schedule timed section drills before the next full simulation."
    else:
        time_note = request.time_management_note.strip()

    recommended: list[FollowUpPractice] = []
    for tid in weak_topic_ids:
        topic = topics_by_id[tid]
        assessment = assessments.get(tid)
        candidate_qids = [
            q.id for q in analysis.questions
            if tid in q.topic_ids and q.parent_id is None and q.relevance == "current"
        ][:4]
        sources: list[Source] = [topic.source]
        if assessment:
            sources.extend(m.source for m in assessment.matches[:2])
        recommended.append(FollowUpPractice(
            topic_id=tid,
            topic_title=topic.title,
            reason=(
                "Recurring family performance gap; practice variant problems and review cited material."
                if any(q.family_id in weak_families for q in analysis.questions if q.id in candidate_qids)
                else "Weak or partial outcome recorded in simulation; revisit core derivation/concepts and retry."
            ),
            question_ids=candidate_qids,
            sources=sources[:4],
        ))

    priority_adjustments = {
        tid: ("increase" if tid in weak_topics else "maintain")
        for tid in sorted({tid for q in questions.values() for tid in q.topic_ids} & topics_by_id.keys())
    }

    guidance_method = "deterministic"
    if request.use_model and model and model.provider and weak_topic_ids:
        evidence_quotes = [
            ref.quote[:200]
            for rec in recommended
            for ref in rec.sources
            if ref.quote
        ]
        joined_evidence = " ".join(evidence_quotes + [q.text[:300] for q in questions.values()])
        payload = {
            "weak_topics": [{"id": tid, "title": topics_by_id[tid].title} for tid in weak_topic_ids],
            "outcomes": [
                {"label": questions[o.question_id].label, "outcome": o.outcome, "note": o.weakness_note}
                for o in request.outcomes
                if o.outcome in ("partial", "stuck") or o.weakness_note
            ],
            "evidence_quotes": evidence_quotes[:10],
        }
        if joined_evidence.strip():
            assisted = model.infer(
                "Summarize concise conceptual weaknesses and concepts to revise based only on the supplied "
                "self-reported outcomes and evidence_quotes. Quote an exact anchor from evidence_quotes or question prompts.",
                payload,
                _WeaknessSynthesis,
                accept=lambda res: phrase_in(normalized(res.anchor), normalized(joined_evidence)),
            )
            if assisted:
                notes = list(dict.fromkeys([*notes, *assisted.conceptual_weaknesses]))
                concepts_to_revise = list(dict.fromkeys([*concepts_to_revise, *assisted.concepts_to_revise]))
                guidance_method = "assisted"

    return PostExamReview(
        recorded_at=now,
        assessment_basis="self_reported",
        disclaimer=(
            "All scores, outcomes, and weakness diagnostics in this review are self-reported by the student "
            "and do not represent objectively verified examination grading."
        ),
        outcomes=request.outcomes,
        self_reported_marks_earned=self_earned,
        self_reported_marks_possible=self_possible,
        solved_count=solved,
        partial_count=partial,
        stuck_count=stuck,
        unattempted_count=unattempted,
        time_management_difficulty=time_difficulty,
        time_management_note=time_note,
        conceptual_weaknesses=notes,
        weak_topic_ids=weak_topic_ids,
        weak_family_ids=weak_family_ids,
        concepts_to_revise=concepts_to_revise,
        recommended_practice=recommended,
        priority_adjustments=priority_adjustments,
        synced_to_roadmap=False,
        guidance_method=guidance_method,
    )
