"""Extract and amend a current syllabus with physical source locations."""

from collections import defaultdict
import re

from app.final_exam.models import Concept, Notice, PageEvidence, Prerequisite, Topic, TopicCorrection
from app.final_exam.text import Line, lines, normalized, source, stable_id

_HEAD = re.compile(r"^(#{1,6})\s+(.+)")
_UNIT = re.compile(r"^(?:unit|module|week|chapter)\s+[\w.-]+\s*[:–—-]\s*(.+)", re.I)
_BULLET = re.compile(r"^\s*[-*•]\s+(.+)")
_NUMBER = re.compile(r"^(\d+(?:\.\d+)*)(?:[.)])?\s+([A-Za-z].*)")
_META = re.compile(r"^(?:(?:course\s+(?:code|name|title)|credits?|semester|academic year|assessments?)\s*:|(?:course\s+)?syllabus$|contents?$|topics?$)", re.I)
_DEP = re.compile(r"^(?:prerequisites?\s+(?:for\s+)?(.+?)\s*:\s*(.+)|(.+?)\s+(?:requires|depends on|builds on)\s+(.+?)[.]?)$", re.I)
_CONCEPTS: tuple[tuple[Concept, str], ...] = (
    ("mathematical", r"\b(?:mathematical|derivation|formula|equations?|calculus|algebra|compute|transform|probability)\b|[=∑∫]"),
    ("practical", r"\b(?:practical|laborator(?:y|ies)|implementation|applications?|simulation|design|workshops?)\b"),
    ("theoretical", r"\b(?:theory|theoretical|concepts?|principles?|definitions?|foundations?|introduction)\b"),
)


def concept_kind(text: str) -> Concept:
    for kind, pattern in _CONCEPTS:
        if re.search(pattern, text, re.I):
            return kind
    return "unspecified"


def _topic_line(line: str, current_heading: int | None) -> tuple[int, str, bool]:
    if match := _HEAD.match(line):
        return len(match[1]), match[2], True
    if match := _UNIT.match(line):
        return 1, match[1], True
    if match := _NUMBER.match(line):
        return len(match[1].split(".")), match[2], True
    if match := _BULLET.match(line):
        return (current_heading or 0) + 1 + (len(line) - len(line.lstrip())) // 2, match[1], False
    return (current_heading or 0) + 1, line.strip(), False


def _dependencies(
    document_id: str, topics: list[Topic], statements: list[tuple[Line, str, str]], initial: list[Prerequisite] | None = None,
) -> tuple[list[Prerequisite], list[Notice]]:
    names: dict[str, list[str]] = defaultdict(list)
    for topic in topics:
        names[normalized(topic.title)].append(topic.id)
    graph: dict[str, set[str]] = defaultdict(set)
    result = list(initial or [])
    for edge in result:
        graph[edge.topic_id].add(edge.prerequisite_id)
    notices: list[Notice] = []
    for line, subject, requirement in statements:
        ref = source(document_id, line)
        endpoints = [names.get(normalized(value), []) for value in (subject, requirement)]
        if any(len(matches) != 1 for matches in endpoints):
            notices.append(Notice(code="prerequisite_unresolved", message="A prerequisite could not be resolved to two syllabus topics.", sources=[ref]))
            continue
        start, end = (entries[0] for entries in endpoints)
        stack = [end]
        visited: set[str] = set()
        while stack:
            candidate = stack.pop()
            if candidate not in visited:
                visited.add(candidate)
                stack.extend(graph[candidate])
        if start in visited:
            notices.append(Notice(code="prerequisite_cycle", message="A prerequisite would create a cycle.", sources=[ref], target=start))
        elif end not in graph[start]:
            graph[start].add(end)
            result.append(Prerequisite(topic_id=start, prerequisite_id=end, source=ref))
    return result, notices


def extract_topics(
    document_id: str, pages: list[PageEvidence], edits: dict[str, TopicCorrection] | None = None
) -> tuple[list[Topic], list[Prerequisite], list[Notice]]:
    topics: list[Topic] = []
    notices: list[Notice] = []
    stack: list[tuple[int, Topic]] = []
    heading: int | None = None
    statements: list[tuple[Line, str, str]] = []
    for line in lines(pages):
        if match := _DEP.match(line.text.strip()):
            statements.append((line, match[1] or match[3], match[2] or match[4]))
            continue
        level, title, is_heading = _topic_line(line.text, heading)
        if _META.match(title) or re.match(r"^(?:page\s+)?\d+\s*(?:of|/)\s*\d+$", title, re.I):
            continue
        if is_heading:
            heading = level
        for candidate in re.split(r"\s*;\s*", title):
            candidate = candidate.strip(" :.-")
            if not candidate or len(candidate) > 180:
                if candidate:
                    notices.append(Notice(code="syllabus_line_unclear", message="This long syllabus passage may need to be split into individual topics.", sources=[source(document_id, line)]))
                continue
            while stack and stack[-1][0] >= level:
                stack.pop()
            parent = stack[-1][1].id if stack else None
            is_core = bool(re.search(r"(?:^core\s*:\s*|\s+\((?:core|required)\)$)", candidate, re.I))
            name = re.sub(r"^core\s*:\s*|\s+\((?:core|required)\)$", "", candidate, flags=re.I).strip()
            identifier = stable_id("topic", parent or "", normalized(name))
            if any(topic.id == identifier for topic in topics):
                continue
            topic = Topic(id=identifier, title=name, parent_id=parent, concept=concept_kind(name),
                          emphasis="core" if is_core else "standard", source=source(document_id, line))
            topics.append(topic)
            stack.append((level, topic))

    dependencies, dependency_notices = _dependencies(document_id, topics, statements)
    notices.extend(dependency_notices)
    if not topics:
        notices.append(Notice(code="syllabus_empty", message="No reliable topics were extracted. Inspect or correct the syllabus text.", sources=[source(document_id, Line(1, 1, ""))] if pages else []))
    if edits:
        by_id = {topic.id: topic for topic in topics}
        for identifier, correction in edits.items():
            if identifier in by_id:
                by_id[identifier] = by_id[identifier].model_copy(update=correction.model_dump())
        topics = list(by_id.values())
    return topics, dependencies, notices


def material_prerequisites(
    document_id: str, pages: list[PageEvidence], topics: list[Topic], existing: list[Prerequisite],
) -> tuple[list[Prerequisite], list[Notice]]:
    """Resolve explicit conceptual dependencies taught in supporting materials."""
    names = {normalized(topic.title) for topic in topics}
    candidates: list[tuple[Line, str, str]] = []
    for line in lines(page for page in pages if not page.uncertain):
        match = _DEP.match(line.text.strip())
        if match:
            subject, requirement = match[1] or match[3], match[2] or match[4]
            if normalized(subject) in names and normalized(requirement) in names:
                candidates.append((line, subject, requirement))
    return _dependencies(document_id, topics, candidates, existing)
