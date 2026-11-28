"""Deterministic structural/numerical validation and optional semantic checks for mocks."""

from difflib import SequenceMatcher
import re

from pydantic import Field

from app.final_exam.adapters import ModelAssistant
from app.final_exam.history import Selection, _marks
from app.final_exam.models import AnalysisResult, Record
from app.final_exam.text import normalized
from app.simulation.models import (
    ExamBlueprint,
    ExamQuestion,
    ExamSectionSpec,
    ValidationCheck,
    ValidationReport,
)

_FIGURE_REF = re.compile(r"\b(?:fig(?:ure)?[.]?\s*[\w.-]+|diagram(?:s)?|table\s*[\w.-]+|as shown)\b", re.I)
_INCOMPLETE_MATH = re.compile(r"(?:\[illegible\]|\b(?:todo|tbd)\b|[=+*/÷^−]\s*$|\.{3}\s*$)", re.I)


class _ItemCheck(Record):
    question_id: str
    relevant_to_topic: bool
    answerable: bool
    reason: str = Field(min_length=3, max_length=240)


class _SemanticBatchCheck(Record):
    items: list[_ItemCheck] = Field(min_length=1, max_length=40)


def _balanced_delimiters(text: str) -> bool:
    pairs = {"(": ")", "[": "]", "{": "}"}
    stack: list[str] = []
    for ch in text:
        if ch in pairs:
            stack.append(pairs[ch])
        elif ch in pairs.values():
            if not stack or stack.pop() != ch:
                return False
    return not stack


def _is_similar(left: str, right: str, threshold: float = 0.85) -> bool:
    norm_l, norm_r = normalized(left), normalized(right)
    if not norm_l or not norm_r:
        return False
    if norm_l == norm_r:
        return True
    return SequenceMatcher(None, norm_l[:1000], norm_r[:1000]).ratio() >= threshold


def _check_math_and_diagrams(question: ExamQuestion) -> tuple[list[str], list[str]]:
    math_errors: list[str] = []
    diagram_errors: list[str] = []
    units: list[tuple[str, str, list, bool]] = [
        (question.label, question.text, question.visual_sources, bool(question.subparts)),
    ] + [
        (sub.label, sub.text, sub.visual_sources or question.visual_sources, False)
        for sub in question.subparts
    ]
    for label, text, visuals, is_parent_stem in units:
        words = normalized(text).split()
        if not is_parent_stem and len(words) < 2:
            math_errors.append(f"Question {label} is too short to be self-contained.")
        if _INCOMPLETE_MATH.search(text) or not _balanced_delimiters(text):
            math_errors.append(f"Question {label} has an incomplete or unbalanced mathematical expression.")
        if _FIGURE_REF.search(text) and not visuals:
            if question.origin == "ai_generated":
                diagram_errors.append(f"AI-generated question {label} references a figure or table without visual support.")
            else:
                diagram_errors.append(f"Question {label} references a figure or table without an attached original visual page.")
    return math_errors, diagram_errors


def validate_exam(
    sections: list[ExamSectionSpec],
    blueprint: ExamBlueprint,
    analysis: AnalysisResult,
    *,
    model: ModelAssistant | None = None,
    semantic_check: bool = False,
) -> ValidationReport:
    """Validate structure, marks, syllabus relevance, uniqueness, math/diagrams, and sources."""
    checks: list[ValidationCheck] = []
    errors: list[str] = []
    warnings: list[str] = []

    valid_topics = {topic.id for topic in analysis.topics}
    valid_pages = {(page.document_id, page.page) for page in analysis.page_evidence}
    valid_docs = {doc for doc, _ in valid_pages} | {analysis.syllabus_document_id} | {p.document_id for p in analysis.papers}

    all_questions = [q for sec in sections for q in sec.questions]
    if not sections or not all_questions:
        errors.append("No questions were assembled for the examination.")
        return ValidationReport(
            valid=False,
            checks=[ValidationCheck(name="structure", passed=False, detail="Examination has no sections or questions.")],
            errors=errors,
        )

    # 1. Section selection rules, compulsory requirements, subpart rollups, and section/total marks
    section_errors: list[str] = []
    marks_errors: list[str] = []
    computed_total_cents = 0

    for sec in sections:
        if not sec.questions:
            section_errors.append(f"Section '{sec.title}' has no questions.")
            continue
        labels = [q.label for q in sec.questions]
        if len(set(labels)) != len(labels):
            section_errors.append(f"Section '{sec.title}' contains duplicate question labels.")
        if sec.selection_mode == "all" and sec.required_count != len(sec.questions):
            section_errors.append(f"Section '{sec.title}' requires all {len(sec.questions)} questions, not {sec.required_count}.")
        if sec.required_count > len(sec.questions):
            section_errors.append(f"Section '{sec.title}' requires {sec.required_count} questions but only {len(sec.questions)} are present.")
        compulsory_set = set(sec.compulsory_labels)
        if not compulsory_set <= set(labels):
            section_errors.append(f"Section '{sec.title}' compulsory labels are missing from its questions.")
        if len(compulsory_set) > sec.required_count:
            section_errors.append(f"Section '{sec.title}' has more compulsory questions than required_count.")
        for q in sec.questions:
            if q.label in compulsory_set and not q.compulsory:
                section_errors.append(f"Question {q.label} in '{sec.title}' must be marked compulsory.")

        q_marks_cents: dict[str, int] = {}
        for q in sec.questions:
            if q.marks is None or q.marks <= 0:
                marks_errors.append(f"Question {q.label} has missing or non-positive marks.")
                continue
            if q.subparts:
                if any(sub.marks is None or sub.marks <= 0 for sub in q.subparts):
                    marks_errors.append(f"Question {q.label} has subparts with missing marks.")
                else:
                    sub_sum = sum(_marks(sub.marks or 0.0) for sub in q.subparts)
                    if sub_sum != _marks(q.marks):
                        marks_errors.append(f"Subpart marks for question {q.label} do not sum to {q.marks:g}.")
            q_marks_cents[q.label] = _marks(q.marks)

        if len(q_marks_cents) == len(sec.questions) and len(compulsory_set) <= sec.required_count <= len(sec.questions):
            sel = Selection(sec.title, tuple(labels), frozenset(compulsory_set), sec.required_count)
            low, high = sel.bounds(q_marks_cents)
            if low != high:
                marks_errors.append(
                    f"Section '{sec.title}' allows selection paths with different totals ({low / 100:g} to {high / 100:g})."
                )
            elif sec.required_marks is not None and _marks(sec.required_marks) != low:
                marks_errors.append(
                    f"Section '{sec.title}' required marks ({sec.required_marks:g}) do not match question marks ({low / 100:g})."
                )
            computed_total_cents += low

    if blueprint.total_marks is not None and not marks_errors:
        if computed_total_cents != _marks(blueprint.total_marks):
            marks_errors.append(
                f"Total required marks ({computed_total_cents / 100:g}) do not match blueprint total ({blueprint.total_marks:g})."
            )
    if len(sections) != len(blueprint.sections) and blueprint.sections:
        section_errors.append(f"Expected {len(blueprint.sections)} sections from blueprint, got {len(sections)}.")

    checks.append(ValidationCheck(
        name="selection_and_compulsory_rules",
        passed=not section_errors,
        detail="All section selection paths and compulsory rules are valid." if not section_errors else "; ".join(section_errors),
    ))
    checks.append(ValidationCheck(
        name="marks_reconciliation",
        passed=not marks_errors,
        detail="Section and total marks match all valid selection paths." if not marks_errors else "; ".join(marks_errors),
    ))
    errors.extend(section_errors)
    errors.extend(marks_errors)

    # 2. Syllabus relevance
    relevance_errors: list[str] = []
    for q in all_questions:
        if not q.topic_ids or not set(q.topic_ids) <= valid_topics:
            relevance_errors.append(f"Question {q.label} is not mapped to valid current syllabus topics.")
    checks.append(ValidationCheck(
        name="syllabus_relevance",
        passed=not relevance_errors,
        detail="All questions map to current syllabus topics." if not relevance_errors else "; ".join(relevance_errors),
    ))
    errors.extend(relevance_errors)

    # 3. Duplicate / excessive similarity (within exam and vs historical for AI items)
    dup_errors: list[str] = []
    for idx, left in enumerate(all_questions):
        for right in all_questions[idx + 1:]:
            if _is_similar(left.text, right.text, 0.85):
                dup_errors.append(f"Questions {left.label} and {right.label} are duplicate or excessively similar.")
    historical_texts = [q.text for q in analysis.questions]
    for q in all_questions:
        if q.origin == "ai_generated":
            if any(_is_similar(q.text, hist, 0.82) for hist in historical_texts):
                dup_errors.append(f"AI-generated question {q.label} reproduces an existing historical question.")
    checks.append(ValidationCheck(
        name="uniqueness",
        passed=not dup_errors,
        detail="No duplicate or near-duplicate questions found." if not dup_errors else "; ".join(dup_errors),
    ))
    errors.extend(dup_errors)

    # 4. Diagrams and math completeness
    math_errors: list[str] = []
    diagram_errors: list[str] = []
    for q in all_questions:
        m_err, d_err = _check_math_and_diagrams(q)
        math_errors.extend(m_err)
        diagram_errors.extend(d_err)
    checks.append(ValidationCheck(
        name="mathematical_completeness",
        passed=not math_errors,
        detail="All problems have balanced notation and complete prompts." if not math_errors else "; ".join(math_errors),
    ))
    checks.append(ValidationCheck(
        name="diagrams_and_support",
        passed=not diagram_errors,
        detail="All figure and table references carry required visual context." if not diagram_errors else "; ".join(diagram_errors),
    ))
    errors.extend(math_errors)
    errors.extend(diagram_errors)

    # 5. Source references
    source_errors: list[str] = []
    for q in all_questions:
        if not q.sources:
            source_errors.append(f"Question {q.label} is missing source references.")
            continue
        for ref in q.sources:
            if valid_pages and (ref.document_id, ref.page) not in valid_pages:
                source_errors.append(f"Question {q.label} cites an invalid document/page reference ({ref.document_id}, page {ref.page}).")
            elif not valid_pages and ref.document_id not in valid_docs:
                source_errors.append(f"Question {q.label} cites an unknown document ({ref.document_id}).")
    checks.append(ValidationCheck(
        name="source_references",
        passed=not source_errors,
        detail="All questions carry verified source references." if not source_errors else "; ".join(source_errors),
    ))
    errors.extend(source_errors)

    # 6. Optional LLM semantic check (never claims mathematical proof)
    semantic_checked = False
    semantic_advisory: str | None = None
    if semantic_check and model and model.provider and not errors:
        topic_names = {t.id: t.title for t in analysis.topics}
        payload = {
            "questions": [
                {
                    "question_id": q.id,
                    "label": q.label,
                    "text": q.text[:1500],
                    "topics": [topic_names[tid] for tid in q.topic_ids if tid in topic_names],
                    "quotes": [ref.quote[:200] for ref in q.sources[:2] if ref.quote],
                }
                for q in all_questions[:25]
            ]
        }
        expected_ids = {q.id for q in all_questions[:25]}
        response = model.infer(
            "Check each question for semantic relevance to its listed syllabus topics and whether the prompt is answerable "
            "without missing premises. Return one check per question_id. Do not invent facts.",
            payload,
            _SemanticBatchCheck,
            accept=lambda res: {item.question_id for item in res.items} == expected_ids,
        )
        if response:
            semantic_checked = True
            semantic_advisory = "LLM semantic validation checked topic relevance and prompt answerability; mathematical correctness is not automatically proved."
            sem_errors = [
                f"Semantic check flagged question {item.question_id}: {item.reason}"
                for item in response.items
                if not item.relevant_to_topic or not item.answerable
            ]
            checks.append(ValidationCheck(
                name="semantic_relevance_and_answerability",
                passed=not sem_errors,
                detail="All checked questions passed semantic relevance and answerability." if not sem_errors else "; ".join(sem_errors),
            ))
            errors.extend(sem_errors)
        else:
            warnings.append("Optional semantic validation was unavailable or unverified; deterministic checks passed.")

    return ValidationReport(
        valid=not errors,
        semantic_checked=semantic_checked,
        semantic_advisory=semantic_advisory,
        checks=checks,
        errors=errors,
        warnings=warnings,
    )
