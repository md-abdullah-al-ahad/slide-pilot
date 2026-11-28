"""Deterministic reconciliation of paper choices and historical statistics."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from difflib import SequenceMatcher
from itertools import combinations
import re

from app.final_exam.models import ExamHistory, Family, Notice, ObservedStructure, Paper, Question, SelectionRule, Topic, TopicHistory, YearHistory
from app.final_exam.text import normalized


@dataclass(frozen=True)
class Selection:
    label: str
    roots: tuple[str, ...]
    compulsory: frozenset[str]
    required: int

    def bounds(self, amounts: dict[str, int]) -> tuple[int, int]:
        fixed = sum(amounts.get(root, 0) for root in self.compulsory)
        optional = sorted(amounts.get(root, 0) for root in self.roots if root not in self.compulsory)
        count = self.required - len(self.compulsory)
        return fixed + sum(optional[:count]), fixed + sum(optional[len(optional) - count:])


@dataclass
class ReconciledPaper:
    paper: Paper
    leaves: list[Question]
    marks: dict[str, Counter[str | None]]
    selections: list[Selection]


def _marks(value: float) -> int:
    return round(value * 100)


def _choice(label: str, roots: list[Question], rule: SelectionRule) -> Selection | None:
    if not roots or rule.mode == "unknown":
        return None
    labels = {root.label: root.id for root in roots}
    if len(labels) != len(roots) or not set(rule.compulsory) <= labels.keys():
        return None
    identities = tuple(labels.values())
    compulsory = frozenset(labels[label] for label in rule.compulsory)
    required = len(roots) if rule.mode == "all" else rule.required
    if required is None or not (len(compulsory) <= required <= len(roots)):
        return None
    if required == len(roots):
        compulsory = frozenset(identities)
    return Selection(label, identities, compulsory, required)


def _groups(paper: Paper, roots: list[Question]) -> list[Selection]:
    if not any(section.rule.source for section in paper.sections):
        group = _choice("Whole paper", roots, paper.rule)
        return [group] if group else []
    # A global choice and local choices may interact in ways this representation
    # cannot safely reduce. An all-questions global rule may coexist with all-only sections.
    if paper.rule.mode == "choose" or paper.rule.compulsory:
        return []
    groups: list[Selection] = []
    if unsectioned := [question for question in roots if not question.section_id]:
        group = _choice("Before sections", unsectioned, paper.rule)
        if group is None:
            return []
        groups.append(group)
    for section in paper.sections:
        items = [question for question in roots if question.section_id == section.id]
        rule = section.rule if section.rule.source else paper.rule
        group = _choice(section.title, items, rule)
        if group is None or (paper.rule.mode == "all" and group.required != len(group.roots)):
            return []
        groups.append(group)
    return groups


def _attribution(question: Question) -> str | None:
    return question.topic_ids[0] if len(question.topic_ids) == 1 else None


def _rollup(
    question: Question, children: dict[str, list[Question]], paper: Paper, notices: list[Notice],
) -> tuple[Counter[str | None] | None, set[str | None]]:
    own_marks = _marks(question.marks) if question.marks is not None else None
    direct = children.get(question.id, [])
    if not direct:
        topic = _attribution(question)
        return (Counter({topic: own_marks}) if own_marks is not None else None), {topic}
    rows = [_rollup(child, children, paper, notices) for child in direct]
    attribution = set().union(*(topics for _, topics in rows))
    if own_topic := _attribution(question):
        attribution.add(own_topic)
    if all(marks is not None for marks, _ in rows):
        merged: Counter[str | None] = Counter()
        for child_marks, _ in rows:
            merged.update(child_marks)
        if own_marks is not None and own_marks != sum(merged.values()):
            notices.append(Notice(
                code="subpart_marks_mismatch", message=f"Printed marks for question {question.label} disagree with its subparts.",
                sources=question.sources, target=question.id,
            ))
            return None, attribution
        return merged, attribution
    if own_marks is not None:
        for child, (ledger, _) in zip(direct, rows):
            if ledger is None:
                notices.append(Notice(
                    code="subpart_mark_unknown",
                    message=f"Question {child.label} has no verified marks. The known parent total is preserved.",
                    sources=child.sources, target=child.id,
                ))
        topic = next(iter(attribution)) if len(attribution) == 1 else None
        return Counter({topic: own_marks}), attribution
    return None, attribution


def _comparable(left: Paper, right: Paper) -> bool:
    return (
        left.year == right.year
        and not (left.session and right.session and normalized(left.session) != normalized(right.session))
        and not (left.course_code and right.course_code and code_key(left.course_code) != code_key(right.course_code))
    )


def code_key(code: str) -> str:
    return re.sub(r"[\W_]", "", code.casefold())


def sitting_key(paper: Paper) -> tuple[int | None, str]:
    return paper.year, normalized(paper.session) if paper.session else paper.id


def _deduplicate(papers: list[Paper], per_paper: dict[str, list[Question]], notices: list[Notice]) -> None:
    by_year: dict[int | None, list[tuple[Paper, tuple]]] = defaultdict(list)
    for paper in sorted(papers, key=lambda candidate: (not candidate.complete, candidate.year is None,
                                                       not bool(candidate.session), not bool(candidate.course_code), candidate.id)):
        questions = per_paper[paper.id]
        fingerprint = tuple((item.label, " ".join(item.text.casefold().split()), item.marks) for item in questions)
        if not fingerprint:
            continue
        peers = [(other, signature) for other, signature in by_year[paper.year] if _comparable(paper, other)]
        original = next((other for other, signature in peers if fingerprint == signature), None)
        uncertain = False
        if original is None and paper.year is not None and paper.session and len(fingerprint) >= 3:
            # Possible rescans require the same identified sitting and numbered
            # outline. Materially different numeric problems are kept apart.
            profile = [(label, marks, re.findall(r"\d+(?:\.\d+)?|[=+*/×÷^∑∫√≤≥<>−-]", text)) for label, text, marks in fingerprint]
            text = " ".join(item[1] for item in fingerprint)[:12000]
            for other, signature in peers:
                if not other.session or other.course_code is None or paper.course_code is None:
                    continue
                if profile == [(label, marks, re.findall(r"\d+(?:\.\d+)?|[=+*/×÷^∑∫√≤≥<>−-]", wording)) for label, wording, marks in signature]:
                    previous = " ".join(item[1] for item in signature)[:12000]
                    if SequenceMatcher(None, previous, text).ratio() >= 0.97:
                        original = other
                        uncertain = True
                        break
        if original:
            paper.duplicate_of = original.id
            message = ("This looks like a rescan of the same sitting. It is excluded until the documents can be distinguished."
                       if uncertain else "The same normalized paper appears more than once. This copy is excluded from statistics.")
            notices.append(Notice(code="possible_duplicate_paper" if uncertain else "duplicate_paper",
                                  message=message, sources=questions[0].sources, target=paper.id))
        else:
            by_year[paper.year].append((paper, fingerprint))

def reconcile(
    papers: list[Paper], questions: list[Question], current_course_code: str | None, notices: list[Notice],
) -> list[ReconciledPaper]:
    per_paper: dict[str, list[Question]] = defaultdict(list)
    for question in questions:
        per_paper[question.paper_id].append(question)
    _deduplicate(papers, per_paper, notices)
    identities = {code_key(paper.course_code) for paper in papers if paper.course_code and not paper.duplicate_of}
    verification_conflict = current_course_code is None and len(identities) > 1
    blocked_choices = {notice.target for notice in notices if notice.code == "choice_unresolved"}
    results: list[ReconciledPaper] = []
    for paper in papers:
        items = per_paper[paper.id]
        children: dict[str, list[Question]] = defaultdict(list)
        for item in items:
            if item.parent_id:
                children[item.parent_id].append(item)
        roots = [item for item in items if item.parent_id is None]
        leaves = [item for item in items if item.id not in children]
        conflict = paper.course_code and current_course_code and code_key(paper.course_code) != code_key(current_course_code)
        evidence = list(paper.fields.values())[:2] or (roots[0].sources[:1] if roots else [])
        if conflict or verification_conflict:
            notices.append(Notice(
                code="course_identity_conflict",
                message="Course codes conflict. This paper is excluded from historical totals until the course identity is clear.",
                sources=evidence, target=paper.id,
            ))
        paper.frequency_eligible = bool(paper.complete and paper.year is not None and not paper.duplicate_of
                                        and not conflict and not verification_conflict)
        mark_conflict = any(notice.code == "conflicting_marks" and notice.target in {item.id for item in items} for notice in notices)
        total_per_root: dict[str, Counter[str | None]] = {}
        for root in roots:
            rolled, _ = _rollup(root, children, paper, notices)
            if rolled is not None:
                total_per_root[root.id] = rolled
        if roots and len(total_per_root) != len(roots):
            notices.append(Notice(code="marks_unresolved", message="At least one question has missing, conflicting or unreadable marks.",
                                  sources=evidence, target=paper.id))
        paper.marks_eligible = paper.frequency_eligible and len(total_per_root) == len(roots) and not mark_conflict
        selections = _groups(paper, roots) if paper.id not in blocked_choices else []
        if roots and not selections:
            notices.append(Notice(code="selection_unresolved", message="The compulsory and optional selection rules could not be verified.",
                                  sources=[item for item in paper.instructions] or evidence, target=paper.id))
        if selections:
            required_flags = {root: (root in group.compulsory) for group in selections for root in group.roots}
            root_for: dict[str, str] = {item.id: item.id for item in roots}
            for item in items:
                if item.parent_id in root_for:
                    root_for[item.id] = root_for[item.parent_id]
                item.compulsory = required_flags.get(root_for.get(item.id, ""))
        if paper.marks_eligible and selections:
            amounts = {key: sum(marks.values()) for key, marks in total_per_root.items()}
            bounds = [group.bounds(amounts) for group in selections]
            low, high = sum(bound[0] for bound in bounds), sum(bound[1] for bound in bounds)
            declared = _marks(paper.total_marks) if paper.total_marks is not None else None
            if declared is not None and (low != declared or high != declared):
                notices.append(Notice(code="paper_total_mismatch", message="The declared total does not match all valid question selections. Required-mark estimates were withheld.",
                                      sources=[paper.fields["total_marks"]], target=paper.id))
                selections = []
            if declared is None:
                notices.append(Notice(code="declared_total_missing", message="The paper's total was not stated. Selection ranges were calculated from printed question marks.",
                                      sources=evidence, target=paper.id))
        paper.required_eligible = paper.marks_eligible and bool(selections)
        results.append(ReconciledPaper(paper, leaves, total_per_root, selections))
    return results


def _distinct_sources(items: list[Question], limit: int = 8) -> list:
    seen: set[tuple[str, int]] = set()
    result = []
    for question in items:
        for ref in question.sources:
            anchor = ref.document_id, ref.page
            if anchor not in seen:
                result.append(ref)
                seen.add(anchor)
                if len(result) >= limit:
                    return result
    return result


def _totals(rows: list[ReconciledPaper]) -> Counter[str | None]:
    counts: Counter[str | None] = Counter()
    for row in rows:
        if row.paper.marks_eligible:
            for ledger in row.marks.values():
                counts.update(ledger)
    return counts


def _topic_history(topic_id: str, rows: list[ReconciledPaper], families: set[str]) -> TopicHistory:
    question_rows = [(row.paper, question) for row in rows if row.paper.frequency_eligible
                     for question in row.leaves if topic_id in question.topic_ids]
    paper_ids = {paper.id for paper, _ in question_rows}
    topic_marks, minimum, maximum = 0, 0, 0
    shares: list[float] = []
    for row in rows:
        if not row.paper.marks_eligible:
            continue
        values = {key: ledger[topic_id] for key, ledger in row.marks.items()}
        offered = sum(values.values())
        total = sum(sum(ledger.values()) for ledger in row.marks.values())
        topic_marks += offered
        if total:
            shares.append(offered / total)
        if row.paper.required_eligible:
            for group in row.selections:
                low, high = group.bounds(values)
                minimum += low
                maximum += high
    return TopicHistory(
        topic_id=topic_id, question_count=len(question_rows), papers=len(paper_ids),
        years=sorted({paper.year for paper, _ in question_rows if paper.year is not None}),
        offered_marks=topic_marks / 100, required_min=minimum / 100, required_max=maximum / 100,
        marks_share=round(sum(shares) / len(shares), 5) if shares else 0,
        recurring_families=len({question.family_id for _, question in question_rows} & families),
        evidence=_distinct_sources([question for _, question in question_rows]),
    )


def _structures(rows: list[ReconciledPaper]) -> tuple[list[ObservedStructure], str | None]:
    counts: dict[str, list[ReconciledPaper]] = defaultdict(list)
    for row in rows:
        if not row.paper.required_eligible:
            continue
        structure = []
        for group in row.selections:
            if group.required == len(group.roots):
                instruction = f"answer all {group.required}"
            else:
                instruction = f"answer {group.required} of {len(group.roots)}"
                if group.compulsory:
                    instruction += f" including {len(group.compulsory)} compulsory"
            heading = re.split(r"\s*[:(]", group.label, maxsplit=1)[0]
            structure.append(f"{heading} · {instruction}")
        if row.paper.total_marks is not None:
            structure.append(f"{row.paper.total_marks:g} marks")
        if row.paper.duration_minutes is not None:
            structure.append(f"{row.paper.duration_minutes} min")
        counts["; ".join(structure)].append(row)
    observed = [
        ObservedStructure(description=description, paper_ids=[row.paper.id for row in group],
                          sources=[ref for row in group for ref in row.paper.instructions[:2]])
        for description, group in sorted(counts.items(), key=lambda item: (-len(item[1]), item[0]))
    ]
    if observed:
        sitting_structures: dict[tuple[int | None, str], set[str]] = defaultdict(set)
        for description, group in counts.items():
            for row in group:
                sitting_structures[sitting_key(row.paper)].add(description)
        sample = len(sitting_structures)
        top = observed[0].description
        top_count = sum(formats == {top} for formats in sitting_structures.values())
        if top_count >= 2 and top_count * 2 > sample:
            return observed, f"A plausible structure to practice is {top}. It was consistently observed in {top_count} of {sample} comparable sittings. Check the current examination instructions."
        return observed, "The available evidence supports observed formats. It is too sparse or varied to infer a common format."
    return observed, None


def history(rows: list[ReconciledPaper], topics: list[Topic], families: list[Family]) -> ExamHistory:
    eligible = [row for row in rows if row.paper.frequency_eligible]
    family_ids = {family.id for family in families}
    totals = _totals(eligible)
    topics_history = [_topic_history(topic.id, eligible, family_ids) for topic in topics]
    years = []
    pairs: Counter[tuple[str, str]] = Counter()
    question_types: Counter[str] = Counter()
    modalities: Counter[str] = Counter()
    by_year: dict[int, list[ReconciledPaper]] = defaultdict(list)
    for row in eligible:
        by_year[row.paper.year].append(row)
        question_types.update(item.kind for item in row.leaves)
        modalities.update(item.modality for item in row.leaves)
        pairs.update(combinations(sorted({topic for item in row.leaves for topic in item.topic_ids}), 2))
    for year, selected in sorted(by_year.items()):
        marks = _totals(selected)
        years.append(YearHistory(
            year=year, papers=len(selected), questions=sum(len(row.leaves) for row in selected),
            offered_marks=sum(marks.values()) / 100, unallocated_marks=marks[None] / 100,
            topics=[_topic_history(topic.id, selected, family_ids) for topic in topics],
        ))
    structures, inferred = _structures(eligible)
    return ExamHistory(
        frequency_papers=len(eligible), marks_papers=sum(row.paper.marks_eligible for row in eligible),
        required_papers=sum(row.paper.required_eligible for row in eligible),
        offered_marks=sum(totals.values()) / 100, unallocated_marks=totals[None] / 100,
        topic_history=topics_history, years=years, question_types=dict(question_types),
        modalities=dict(modalities), structures=structures, structure_inference=inferred,
        co_occurrence=[(a, b, count) for (a, b), count in pairs.most_common(30)],
    )
