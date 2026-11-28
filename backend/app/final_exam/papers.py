"""Conservative structural extraction of numbered examination papers."""

from collections import defaultdict
from dataclasses import dataclass, field
import re

from app.final_exam.models import ExamSection, Notice, PageEvidence, Paper, Question, SelectionRule, Source
from app.final_exam.text import Line, lines, source, stable_id

_SECTION = re.compile(r"^(?:section|part)\s+([A-Z]|\d+|[IVX]+)\b.*", re.I)
_ROOT = re.compile(r"^\s*(?:(?:question|q)[.]?\s*)?(\d{1,2})\s*(?:[.)\]:]|\s*[-–]\s*|(?=\([a-z]+\)))\s*(.*)$", re.I)
_CHILD = re.compile(r"^\s*\(?([a-z]{1,4}|[ivx]+|\d{1,2})[.)]\s*(.*)$", re.I)
_FIGURE = re.compile(r"\b(?:fig(?:ure)?[.]?\s*[\w.-]+|diagram(?:s)?|graph|table\s*[\w.-]+|as shown)\b", re.I)
_PAGE_LABEL = re.compile(r"^(?:page\s+)?(\d+)\s*(?:of|/)\s*(\d+)$", re.I)
_ACTION = re.compile(r"^(?:instructions?\s*:\s*)?(?:answer|attempt|respond to|choose|select)\b", re.I)
_MANDATORY = re.compile(r"^(?:q(?:uestions?)?[.]?\s*)?(\d{1,2}(?:(?:\s*,\s*|\s+and\s+)\d{1,2})*)\s+(?:is|are)\s+compulsory\b", re.I)
_MARKS = re.compile(
    r"(?:(?<!\S)\[\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:marks?|points?|pts?)?\s*\]"
    r"|\(\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:marks?|points?|pts?)\s*\)"
    r"|(?: {2,}|\t+)(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:marks?|points?|pts?)?"
    r"|(?<!\S)(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:marks?|points?|pts?))\s*$", re.I
)
_FIELD_PATTERNS = {
    "course_code": re.compile(r"\b(?:course|subject)(?:\s+(?:code|no[.]?|number))\s*[:–-]?\s*([A-Z]{1,12}[ -]?\d[\w-]{1,14})\b", re.I),
    "course_name": re.compile(r"\b(?:course|subject)\s+(?:name|title)\s*[:–-]\s*(.{1,180}?)(?=\s{2,}|$)", re.I),
    "session": re.compile(r"\b(?:session|term)\s*[:–-]\s*(.{1,180}?)(?=\s{2,}|$)", re.I),
    "total_marks": re.compile(r"\b(?:(?:total|full|maximum|max[.]?)\s*(?:marks|points)|marks\s*\(total\))\s*[:=–-]?\s*(\d{1,5}(?:[.,]\d{1,2})?)\b", re.I),
    "duration_minutes": re.compile(r"\b(?:duration|time(?:\s+allowed)?)\s*[:=–-]?\s*(\d+(?:[.]\d+)?)\s*(hours?|hrs?|h\b|minutes?|mins?|m\b)(?:\s+(\d+)\s*(?:minutes?|mins?))?", re.I),
    "year": re.compile(r"\b(?:academic\s+year|year|exam(?:ination)?|session)\s*[:=–-]?\s*(19\d{2}|20\d{2}|2100)\b", re.I),
}
_NUMBERS = dict(zip(
    ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"),
    range(1, 13),
))
_COUNT = re.compile(r"\b(?:any|exactly)?\s*(\d{1,2}|" + "|".join(_NUMBERS) + r")\s+(?:of\b|questions?\b|from\b)", re.I)
_INSTRUCTIONS = re.compile(r"^(?:instructions?|general instructions|read\b|show all\b|use a\b|all questions\b)", re.I)


@dataclass
class _QuestionDraft:
    id: str
    section_id: str
    label: str
    parent_id: str | None
    lines: list[tuple[Line, str]] = field(default_factory=list)
    marks: float | None = None
    marks_source: Source | None = None


def _metadata(paper: Paper, line: Line) -> bool:
    updates: dict[str, str | int | float] = {}
    for name, pattern in _FIELD_PATTERNS.items():
        if name in paper.fields or not (match := pattern.search(line.text)):
            continue
        value = match[1].strip()
        if name == "duration_minutes":
            value = int(float(value) * (60 if match[2].lower().startswith("h") else 1)) + int(match[3] or 0)
            if not 0 < value <= 1440:
                continue
        elif name == "total_marks":
            value = float(value.replace(",", "."))
            if not 0 < value <= 10000:
                continue
        elif name == "year":
            value = int(value)
        updates[name] = value
        paper.fields[name] = source(paper.document_id, line)
    for name, value in updates.items():
        setattr(paper, name, value)
    # Repeated page headers can contain fields already captured on page one.
    return bool(updates or any(pattern.match(line.text.strip()) for pattern in _FIELD_PATTERNS.values()))


def _rule(previous: SelectionRule, line: Line, document_id: str) -> SelectionRule:
    text = line.text.strip()
    ref = source(document_id, line)
    if match := _MANDATORY.match(text):
        return previous.model_copy(update={
            "compulsory": sorted(set(previous.compulsory + re.findall(r"\d+", match[1]))),
            "source": previous.source or ref,
        })
    if re.search(r"\b(?:answer|attempt)\s+all\b|\ball questions\s+are compulsory\b", text, re.I):
        proposed = SelectionRule(mode="all", compulsory=previous.compulsory, source=ref)
    elif match := _COUNT.search(text):
        count = _NUMBERS.get(match[1].lower(), int(match[1]) if match[1].isdigit() else 0)
        proposed = SelectionRule(mode="choose", required=count, compulsory=previous.compulsory, source=ref) if count else previous
    else:
        return previous
    if previous.mode != "unknown" and (proposed.mode, proposed.required) != (previous.mode, previous.required):
        return SelectionRule(compulsory=previous.compulsory, source=ref)
    return proposed


def _kind(text: str, visual: bool) -> tuple[str, str]:
    word = normalized_action(text)
    math = bool(re.search(r"(?:\d\s*[+×*/=−-]\s*\w|[=∑∫√]|sin\(|cos\(|given\s+\w+\s*=)", text, re.I))
    if word in ("define", "state", "list", "name"):
        return "definition", "mixed" if math else "theory"
    if word in ("derive", "prove", "show"):
        return "derivation", "mixed" if math else "theory"
    if word in ("compare", "contrast", "distinguish", "differentiate"):
        return "comparison", "mixed" if math else "theory"
    if word in ("compute", "evaluate", "solve") and (math or re.search(r"\d", text)):
        return "numerical", "numerical"
    if word in ("compute", "evaluate", "solve", "design", "implement", "construct", "draw", "analyze", "apply"):
        return "problem_solving", "mixed" if math or visual else "unknown"
    if word in ("explain", "describe", "discuss", "justify", "outline"):
        return "theory", "mixed" if math else "theory"
    return "other", "mixed" if math else "unknown"


def normalized_action(text: str) -> str:
    text = re.sub(r"^\s*(?:\(?[a-z0-9]+[.)]\s+)", "", text, flags=re.I)
    match = re.search(r"[A-Za-z]+", text)
    if not match:
        return ""
    word = match[0].lower()
    return {
        "calculate": "compute", "determine": "compute", "find": "compute",
        "describe": "explain", "differentiate": "compare", "contrast": "compare",
        "evaluate": "compute", "obtain": "compute", "analyse": "analyze",
    }.get(word, word)


def _append(draft: _QuestionDraft, line: Line, text: str, paper: Paper, notices: list[Notice]) -> None:
    if not text:
        draft.lines.append((line, ""))
        return
    match = _MARKS.search(text)
    if match:
        marks = float(next(value for value in match.groups() if value is not None).replace(",", "."))
        marks_ref = source(paper.document_id, line, quote=match[0].strip())
        if marks > 10000 or (draft.marks_source is not None and draft.marks != marks):
            notices.append(Notice(code="conflicting_marks", message="This item has conflicting or invalid marks.", sources=[marks_ref], target=draft.id))
            draft.marks = None
        else:
            draft.marks = marks
        draft.marks_source = marks_ref
        text = text[:match.start()].rstrip()
    draft.lines.append((line, text))


def _finish(draft: _QuestionDraft, paper: Paper, visual_pages: set[int]) -> Question:
    groups: dict[int, list[Line]] = defaultdict(list)
    for line, _ in draft.lines:
        groups[line.page].append(line)
    refs = [
        source(paper.document_id, group[0], group[-1], "\n".join(line.text.strip() for line in group))
        for group in groups.values()
    ]
    text = "\n".join(text for _, text in draft.lines if text).strip() or draft.label
    visual = [
        source(paper.document_id, line) for line, fragment in draft.lines if _FIGURE.search(fragment)
    ]
    for ref in refs:
        if ref.page in visual_pages and not any(item.page == ref.page for item in visual):
            visual.append(Source(document_id=paper.document_id, page=ref.page))
    kind, modality = _kind(text, bool(visual))
    return Question(
        id=draft.id, paper_id=paper.id, section_id=draft.section_id, label=draft.label,
        parent_id=draft.parent_id, text=text[:30000], marks=draft.marks, marks_source=draft.marks_source,
        kind=kind, modality=modality, sources=refs, visual_sources=visual,
    )


def extract_paper(document_id: str, pages: list[PageEvidence]) -> tuple[Paper, list[Question], list[Notice]]:
    paper = Paper(id=stable_id("paper", document_id), document_id=document_id)
    notices: list[Notice] = []
    drafts: list[_QuestionDraft] = []
    by_label: dict[tuple[str, str], _QuestionDraft] = {}
    section: ExamSection | None = None
    current: _QuestionDraft | None = None
    root: _QuestionDraft | None = None
    letter_part: _QuestionDraft | None = None
    printed_pages: dict[int, tuple[int, int]] = {}

    def start_question(line: Line, label: str, text: str, parent: _QuestionDraft | None = None) -> _QuestionDraft:
        section_id = section.id if section else ""
        key = (section_id, label)
        if key in by_label:
            notices.append(Notice(code="duplicate_question_number", message="A question number occurs more than once in this section.", sources=[source(document_id, line)], target=paper.id))
        identifier = stable_id("q", paper.id, section_id, label, str(len(drafts)) if key in by_label else "")
        draft = _QuestionDraft(identifier, section_id, label, parent.id if parent else None)
        by_label[key] = draft
        drafts.append(draft)
        _append(draft, line, text, paper, notices)
        return draft

    for line in lines(pages):
        text = line.text.strip()
        if match := _PAGE_LABEL.fullmatch(text):
            printed_pages[line.page] = (int(match[1]), int(match[2]))
            continue
        if _metadata(paper, line) and not _ROOT.match(text):
            continue
        if match := _SECTION.fullmatch(text):
            section = ExamSection(
                id=stable_id("section", paper.id, match[1].casefold(), str(len(paper.sections))),
                title=text, source=source(document_id, line),
            )
            paper.sections.append(section)
            current = root = letter_part = None
            continue
        if _ACTION.match(text) or _MANDATORY.match(text) or (current is None and _INSTRUCTIONS.match(text)):
            paper.instructions.append(source(document_id, line))
            if section:
                section.rule = _rule(section.rule, line, document_id)
            else:
                paper.rule = _rule(paper.rule, line, document_id)
            if re.search(r"\b(?:either|except|from each|from both|in addition)\b", text, re.I):
                notices.append(Notice(code="choice_unresolved", message="This selection instruction needs review before marks can be aggregated.", sources=[source(document_id, line)], target=paper.id))
            continue
        if match := _ROOT.match(text):
            label, fragment = match.groups()
            if child := _CHILD.match(fragment):
                if root is None or root.label != label:
                    root = start_question(line, label, "")
                current = letter_part = start_question(line, f"{label}.{child[1].lower()}", child[2], root)
            else:
                current = root = start_question(line, label, fragment)
                letter_part = None
            continue
        if root and (match := _CHILD.match(text)):
            part = match[1].lower()
            if len(part) == 1 and (part != "i" or letter_part is None):
                current = letter_part = start_question(line, f"{root.label}.{part}", match[2], root)
            elif letter_part:
                current = start_question(line, f"{letter_part.label}.{part}", match[2], letter_part)
            else:
                current = start_question(line, f"{root.label}.{part}", match[2], root)
            continue
        if current and not re.match(r"^(?:turn over|continued|end of (?:paper|questions)|page\s+\d+)$", text, re.I):
            if re.fullmatch(r"(?:(?:or|either)[:.]?)", text, re.I):
                notices.append(Notice(code="choice_unresolved", message="An either/or alternative needs an explicit, supported selection rule.", sources=[source(document_id, line)], target=paper.id))
            _append(current, line, text, paper, notices)

    visual_pages = {page.number for page in pages if page.visual}
    questions = [_finish(draft, paper, visual_pages) for draft in drafts]
    if not questions:
        notices.append(Notice(code="questions_missing", message="No numbered questions could be extracted.", target=paper.id))
    expected = max((total for _, total in printed_pages.values()), default=len(pages))
    if len(pages) < expected or any(label != physical or total != expected for physical, (label, total) in printed_pages.items()):
        refs = [Source(document_id=document_id, page=physical, quote=f"Printed page {label} of {total}")
                for physical, (label, total) in sorted(printed_pages.items())][:5]
        notices.append(Notice(code="pages_missing", message="Printed page numbering indicates missing, out of order or conflicting pages.", sources=refs, target=paper.id))
    unreadable = [Source(document_id=document_id, page=page.number) for page in pages if page.uncertain or page.method == "unreadable"]
    if unreadable:
        notices.append(Notice(code="paper_page_uncertain", message="This paper has unreadable or uncertain page evidence. Its questions are browsable but are excluded from historical totals.", sources=unreadable[:10], target=paper.id))
    if paper.year is None:
        notices.append(Notice(code="paper_year_missing", message="The examination year could not be confirmed.",
                              sources=[Source(document_id=document_id, page=pages[0].number)] if pages else [], target=paper.id))
    paper.complete = bool(questions) and not any(
        notice.code in ("pages_missing", "paper_page_uncertain", "duplicate_question_number") for notice in notices
    )
    return paper, questions, notices
