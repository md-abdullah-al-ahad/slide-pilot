"""Deterministic examination blueprint construction and adjustment validation."""

from collections import Counter, defaultdict
import re

from app.final_exam.history import Selection, _groups, _marks, _rollup, sitting_key
from app.final_exam.models import AnalysisResult, PageEvidence, Paper, Question, Source
from app.final_exam.papers import extract_paper
from app.final_exam.text import stable_id
from app.simulation.models import (
    BlueprintAdjustmentRequest,
    BlueprintSection,
    BlueprintSlot,
    BlueprintSubpart,
    ExamBlueprint,
)


def _topic_and_kind_distributions(
    analysis: AnalysisResult,
    eligible_papers: list[Paper],
) -> tuple[dict[str, float], dict[str, int]]:
    topic_marks: dict[str, float] = {}
    if analysis.history.topic_history:
        for item in analysis.history.topic_history:
            if item.offered_marks > 0:
                topic_marks[item.topic_id] = round(item.offered_marks, 2)
    if not topic_marks:
        for assessment in analysis.topic_assessments:
            topic_marks[assessment.topic_id] = round(assessment.academic_importance, 2)

    if eligible_papers:
        eligible_ids = {paper.id for paper in eligible_papers}
        parent_ids = {q.parent_id for q in analysis.questions if q.parent_id}
        kinds = Counter(
            q.kind for q in analysis.questions
            if q.paper_id in eligible_ids and q.id not in parent_ids
        )
        type_dist = dict(kinds)
    else:
        type_dist = dict(analysis.history.question_types)
    return topic_marks, type_dist


def _build_sections_from_paper(
    paper: Paper,
    questions: list[Question],
    selections: list[Selection],
) -> list[BlueprintSection]:
    by_id = {q.id: q for q in questions}
    children: dict[str, list[Question]] = defaultdict(list)
    for q in questions:
        if q.parent_id:
            children[q.parent_id].append(q)

    sections: list[BlueprintSection] = []
    if not selections:
        return sections

    section_titles = {section.id: section.title for section in paper.sections}
    for index, group in enumerate(selections, 1):
        slots: list[BlueprintSlot] = []
        offered_marks = 0.0
        root_marks_list: list[float] = []
        compulsory_labels: list[str] = []
        for root_id in group.roots:
            root = by_id[root_id]
            direct = children.get(root_id, [])
            subparts = [
                BlueprintSubpart(label=sub.label, marks=sub.marks, preferred_kind=sub.kind)
                for sub in direct
            ]
            rolled_marks = root.marks
            if rolled_marks is None and direct and all(sub.marks is not None for sub in direct):
                rolled_marks = round(sum(sub.marks or 0.0 for sub in direct), 2)
            if rolled_marks is not None:
                offered_marks += rolled_marks
                root_marks_list.append(rolled_marks)
            is_compulsory = root_id in group.compulsory
            if is_compulsory:
                compulsory_labels.append(root.label)
            topic_ids = list(dict.fromkeys(
                root.topic_ids + [tid for sub in direct for tid in sub.topic_ids]
            ))
            slots.append(BlueprintSlot(
                label=root.label,
                marks=rolled_marks,
                compulsory=is_compulsory,
                subparts=subparts,
                preferred_topic_ids=topic_ids,
                preferred_kind=root.kind if root.kind != "other" else (direct[0].kind if direct else None),
            ))
        sec_title = section_titles.get(by_id[group.roots[0]].section_id, group.label) if group.roots else group.label
        if sec_title == "Before sections":
            sec_title = f"Section {index}"
        selection_mode = "all" if group.required == len(group.roots) else "choose"
        uniform_marks = root_marks_list[0] if root_marks_list and len(set(root_marks_list)) == 1 else None
        required_marks: float | None = None
        if len(root_marks_list) == len(group.roots):
            amounts = {root_id: _marks(m) for root_id, m in zip(group.roots, root_marks_list)}
            low, high = group.bounds(amounts)
            if low == high:
                required_marks = round(low / 100.0, 2)
        sections.append(BlueprintSection(
            id=f"sec-{index}",
            title=sec_title,
            selection_mode=selection_mode,
            question_count=len(group.roots),
            required_count=group.required,
            compulsory_labels=compulsory_labels,
            marks_per_question=uniform_marks,
            total_offered_marks=round(offered_marks, 2) if len(root_marks_list) == len(group.roots) else None,
            total_required_marks=required_marks,
            slots=slots,
        ))
    return sections


def _official_from_syllabus(
    analysis: AnalysisResult,
    syllabus_pages: list[PageEvidence],
) -> ExamBlueprint | None:
    """Detect explicit official examination format declarations inside the current syllabus."""
    if not syllabus_pages:
        return None
    full_text = "\n".join(page.text for page in syllabus_pages)
    if not re.search(r"\b(?:total\s+marks|full\s+marks|duration|answer\s+(?:all|any)|section\s+[A-Z0-9])\b", full_text, re.I):
        return None

    paper, questions, notices = extract_paper(analysis.syllabus_document_id, syllabus_pages)
    if not questions or paper.total_marks is None or paper.duration_minutes is None:
        return None
    if any(notice.code in ("choice_unresolved", "conflicting_marks", "duplicate_question_number") for notice in notices):
        return None

    children: dict[str, list[Question]] = defaultdict(list)
    for q in questions:
        if q.parent_id:
            children[q.parent_id].append(q)
    roots = [q for q in questions if q.parent_id is None]
    selections = _groups(paper, roots)
    if not selections:
        return None

    dummy_notices = []
    for root in roots:
        rolled, _ = _rollup(root, children, paper, dummy_notices)
        if rolled is None:
            return None
        if root.marks is None:
            root.marks = round(sum(rolled.values()) / 100.0, 2)
    sections = _build_sections_from_paper(paper, questions, selections)
    if not sections or any(sec.total_required_marks is None for sec in sections):
        return None
    section_sum = round(sum(sec.total_required_marks or 0.0 for sec in sections), 2)
    if round(paper.total_marks, 2) != section_sum:
        return None

    topic_marks, type_dist = _topic_and_kind_distributions(analysis, [])
    sources = list(paper.instructions[:4]) or list(paper.fields.values())[:4]
    return ExamBlueprint(
        id=stable_id("bp-official", analysis.syllabus_document_id, str(paper.total_marks), str(paper.duration_minutes)),
        analysis_id=analysis.syllabus_document_id,
        title=f"Official Examination Blueprint ({analysis.syllabus_title})",
        source_kind="official",
        origin_kind="official",
        confirmed=True,
        duration_minutes=paper.duration_minutes,
        total_marks=paper.total_marks,
        sections=sections,
        topic_marks_distribution=topic_marks,
        question_type_distribution=type_dist,
        evidence_sources=sources,
        supporting_paper_ids=[],
        notices=["Derived from official examination instructions in the current syllabus document."],
    )


def _paper_structure_signature(paper: Paper, sections: list[BlueprintSection]) -> tuple:
    return (
        paper.duration_minutes,
        paper.total_marks,
        tuple(
            (
                sec.selection_mode,
                sec.question_count,
                sec.required_count,
                len(sec.compulsory_labels),
                sec.total_required_marks,
            )
            for sec in sections
        ),
    )


def build_blueprint(
    analysis: AnalysisResult,
    analysis_id: str,
    syllabus_pages: list[PageEvidence] | None = None,
) -> ExamBlueprint:
    """Build a deterministic examination blueprint from official instructions or verified history."""
    if syllabus_pages:
        official = _official_from_syllabus(analysis, syllabus_pages)
        if official is not None:
            return official.model_copy(update={"analysis_id": analysis_id})

    eligible = [
        paper for paper in analysis.papers
        if paper.required_eligible and paper.frequency_eligible and not paper.duplicate_of
    ]
    topic_marks, type_dist = _topic_and_kind_distributions(analysis, eligible)
    if not eligible:
        return ExamBlueprint(
            id=stable_id("bp-insufficient", analysis_id),
            analysis_id=analysis_id,
            title="Examination Blueprint (Insufficient Evidence)",
            source_kind="insufficient",
            origin_kind="insufficient",
            confirmed=False,
            duration_minutes=None,
            total_marks=None,
            sections=[],
            topic_marks_distribution=topic_marks,
            question_type_distribution=type_dist,
            evidence_sources=[],
            supporting_paper_ids=[],
            notices=[
                "Available examination evidence does not establish verified marks and question-selection rules. "
                "Inspect and adjust the blueprint manually or practice directly from past questions and topics."
            ],
        )

    per_paper: dict[str, list[Question]] = defaultdict(list)
    for q in analysis.questions:
        per_paper[q.paper_id].append(q)

    grouped: dict[tuple, list[tuple[Paper, list[BlueprintSection]]]] = defaultdict(list)
    for paper in eligible:
        items = per_paper[paper.id]
        roots = [q for q in items if q.parent_id is None]
        selections = _groups(paper, roots)
        sections = _build_sections_from_paper(paper, items, selections)
        if not sections:
            continue
        sig = _paper_structure_signature(paper, sections)
        grouped[sig].append((paper, sections))

    if not grouped:
        return ExamBlueprint(
            id=stable_id("bp-insufficient", analysis_id, "no-sections"),
            analysis_id=analysis_id,
            title="Examination Blueprint (Insufficient Evidence)",
            source_kind="insufficient",
            origin_kind="insufficient",
            confirmed=False,
            topic_marks_distribution=topic_marks,
            question_type_distribution=type_dist,
            notices=["Section selection rules could not be mapped into a valid blueprint. Adjust the blueprint manually."],
        )

    ranked = sorted(grouped.items(), key=lambda entry: (-len(entry[1]), -(entry[1][0][0].year or 0), entry[1][0][0].id))
    top_sig, top_items = ranked[0]
    sittings_all = {sitting_key(paper) for paper, _ in [pair for pairs in grouped.values() for pair in pairs]}
    sittings_top = {sitting_key(paper) for paper, _ in top_items}

    if len(sittings_all) >= 2 and (len(sittings_top) < 2 or len(sittings_top) * 2 <= len(sittings_all)):
        sources = [ref for items in grouped.values() for paper, _ in items for ref in paper.instructions[:2]][:8]
        return ExamBlueprint(
            id=stable_id("bp-conflict", analysis_id),
            analysis_id=analysis_id,
            title="Examination Blueprint (Conflicting Historical Structures)",
            source_kind="insufficient",
            origin_kind="insufficient",
            confirmed=False,
            duration_minutes=None,
            total_marks=None,
            sections=[],
            topic_marks_distribution=topic_marks,
            question_type_distribution=type_dist,
            evidence_sources=sources,
            supporting_paper_ids=[paper.id for paper, _ in [pair for pairs in grouped.values() for pair in pairs]],
            notices=[
                f"Verified papers show {len(grouped)} incompatible formats across {len(sittings_all)} sittings. "
                "Do not infer a single rule automatically; review and set your desired blueprint before generating a mock."
            ],
        )

    template_paper, template_sections = max(
        top_items,
        key=lambda item: (item[0].year or 0, item[0].duration_minutes is not None, item[0].id),
    )
    total_marks = template_paper.total_marks
    if total_marks is None and all(sec.total_required_marks is not None for sec in template_sections):
        total_marks = round(sum(sec.total_required_marks or 0.0 for sec in template_sections), 2)
    notices: list[str] = []
    if len(sittings_all) == 1:
        notices.append(
            "Historically inferred from 1 verified sitting. Inspect the structure and confirm or adjust as needed."
        )
    else:
        notices.append(
            f"Historically inferred from {len(sittings_top)} of {len(sittings_all)} comparable verified sittings. "
            "Check current official examination instructions if the format changed."
        )
    if template_paper.duration_minutes is None:
        notices.append("Past papers did not specify duration; default 120 minutes is suggested and editable.")
    evidence_sources = [ref for paper, _ in top_items for ref in (paper.instructions[:2] or list(paper.fields.values())[:2])][:8]

    return ExamBlueprint(
        id=stable_id("bp-hist", analysis_id, template_paper.id),
        analysis_id=analysis_id,
        title=f"Historically Inferred Blueprint ({analysis.syllabus_title})",
        source_kind="historically_inferred",
        origin_kind="historically_inferred",
        confirmed=True,
        duration_minutes=template_paper.duration_minutes or 120,
        total_marks=total_marks,
        sections=template_sections,
        topic_marks_distribution=topic_marks,
        question_type_distribution=type_dist,
        evidence_sources=evidence_sources,
        supporting_paper_ids=[paper.id for paper, _ in top_items],
        notices=notices,
    )


def validate_and_apply_adjustment(
    existing: ExamBlueprint,
    payload: BlueprintAdjustmentRequest,
) -> ExamBlueprint:
    """Validate student-edited blueprint constraints deterministically."""
    if payload.analysis_id != existing.analysis_id:
        raise ValueError("Blueprint adjustment must target the selected examination analysis.")

    seen_sec_ids: set[str] = set()
    section_required_total = 0.0
    normalized_sections: list[BlueprintSection] = []

    for index, sec in enumerate(payload.sections, 1):
        sec_id = sec.id.strip() or f"sec-{index}"
        if sec_id in seen_sec_ids:
            raise ValueError(f"Duplicate section identifier '{sec_id}'.")
        seen_sec_ids.add(sec_id)
        if sec.required_count > sec.question_count:
            raise ValueError(f"Section '{sec.title}' cannot require more questions than it offers.")
        if sec.selection_mode == "all" and sec.required_count != sec.question_count:
            raise ValueError(f"Section '{sec.title}' uses 'all' mode, so required_count must equal question_count.")
        if len(sec.compulsory_labels) > sec.required_count:
            raise ValueError(f"Section '{sec.title}' has more compulsory questions than required_count.")

        slots = list(sec.slots)
        if slots and len(slots) != sec.question_count:
            raise ValueError(f"Section '{sec.title}' must define {sec.question_count} question slots.")
        if not slots:
            default_mark = sec.marks_per_question
            if default_mark is None and sec.total_required_marks is not None:
                default_mark = round(sec.total_required_marks / sec.required_count, 2)
            slots = [
                BlueprintSlot(
                    label=f"Q{index}.{slot_i}" if len(payload.sections) > 1 else str(slot_i),
                    marks=default_mark,
                    compulsory=(
                        sec.selection_mode == "all"
                        or str(slot_i) in sec.compulsory_labels
                        or f"Q{index}.{slot_i}" in sec.compulsory_labels
                    ),
                )
                for slot_i in range(1, sec.question_count + 1)
            ]

        slot_labels = [slot.label for slot in slots]
        if len(set(slot_labels)) != len(slot_labels):
            raise ValueError(f"Section '{sec.title}' contains duplicate question labels.")
        if not set(sec.compulsory_labels) <= set(slot_labels):
            raise ValueError(f"Compulsory labels in section '{sec.title}' must match defined slot labels.")

        compulsory_set = set(sec.compulsory_labels)
        updated_slots: list[BlueprintSlot] = []
        slot_marks: dict[str, int] = {}
        for slot in slots:
            m = slot.marks if slot.marks is not None else sec.marks_per_question
            if m is None and slot.subparts and all(sub.marks is not None for sub in slot.subparts):
                m = round(sum(sub.marks or 0.0 for sub in slot.subparts), 2)
            if m is None or m <= 0:
                raise ValueError(f"Each question slot in section '{sec.title}' must have positive marks.")
            if slot.subparts and all(sub.marks is not None for sub in slot.subparts):
                sub_sum = round(sum(sub.marks or 0.0 for sub in slot.subparts), 2)
                if round(m, 2) != sub_sum:
                    raise ValueError(f"Subpart marks for '{slot.label}' must sum to {m:g}.")
            is_comp = slot.compulsory or slot.label in compulsory_set or sec.selection_mode == "all"
            if is_comp:
                compulsory_set.add(slot.label)
            slot_marks[slot.label] = _marks(m)
            updated_slots.append(slot.model_copy(update={"marks": m, "compulsory": is_comp}))

        if len(compulsory_set) > sec.required_count:
            raise ValueError(f"Section '{sec.title}' compulsory count exceeds required_count.")

        group = Selection(
            label=sec.title,
            roots=tuple(slot_labels),
            compulsory=frozenset(compulsory_set),
            required=sec.required_count,
        )
        low, high = group.bounds(slot_marks)
        if low != high:
            raise ValueError(
                f"Optional questions in section '{sec.title}' have unequal marks ({low / 100:g} to {high / 100:g}), "
                "which makes section total marks ambiguous."
            )
        sec_req_marks = round(low / 100.0, 2)
        if sec.total_required_marks is not None and round(sec.total_required_marks, 2) != sec_req_marks:
            raise ValueError(
                f"Section '{sec.title}' total_required_marks ({sec.total_required_marks:g}) does not match slot selection marks ({sec_req_marks:g})."
            )
        offered = round(sum(slot_marks.values()) / 100.0, 2)
        section_required_total += sec_req_marks
        normalized_sections.append(sec.model_copy(update={
            "id": sec_id,
            "compulsory_labels": sorted(compulsory_set),
            "total_offered_marks": offered,
            "total_required_marks": sec_req_marks,
            "slots": updated_slots,
        }))

    if round(section_required_total, 2) != round(payload.total_marks, 2):
        raise ValueError(
            f"Blueprint total_marks ({payload.total_marks:g}) must equal the sum of required section marks ({section_required_total:g})."
        )

    return ExamBlueprint(
        id=stable_id("bp-adj", existing.analysis_id, str(payload.total_marks), str(payload.duration_minutes), str(len(normalized_sections))),
        analysis_id=existing.analysis_id,
        title=payload.title or existing.title.replace("(Insufficient Evidence)", "(Student Adjusted)").replace("(Conflicting Historical Structures)", "(Student Adjusted)"),
        source_kind="adjusted",
        origin_kind=existing.origin_kind,
        confirmed=True,
        duration_minutes=payload.duration_minutes,
        total_marks=payload.total_marks,
        sections=normalized_sections,
        topic_marks_distribution=payload.topic_marks_distribution or existing.topic_marks_distribution,
        question_type_distribution=payload.question_type_distribution or existing.question_type_distribution,
        evidence_sources=existing.evidence_sources,
        supporting_paper_ids=existing.supporting_paper_ids,
        notices=["Student-adjusted examination blueprint."],
    )
