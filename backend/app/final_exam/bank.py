"""Question-bank filters over an immutable, published analysis."""

from typing import Annotated, Literal

from pydantic import Field

from app.final_exam.models import AnalysisResult, QuestionBank, QuestionKind, Record, Relevance, Year
from app.final_exam.text import normalized

_UNKNOWN_SORT = chr(0x10FFFF)


class BankFilters(Record):
    search: Annotated[str, Field(max_length=200)] = ""
    year: Year | None = None
    session: Annotated[str, Field(max_length=180)] | None = None
    topic_id: str | None = None
    kind: QuestionKind | None = None
    min_marks: Annotated[float, Field(ge=0, le=10000)] | None = None
    max_marks: Annotated[float, Field(ge=0, le=10000)] | None = None
    recurring: bool | None = None
    family_id: str | None = None
    relevance: Relevance | None = None
    min_priority: Annotated[float, Field(ge=0, le=100)] | None = None
    sort: Literal["newest", "oldest", "session", "topic", "kind", "marks", "recurrence", "family", "relevance", "priority"] = "newest"
    offset: Annotated[int, Field(ge=0)] = 0
    limit: Annotated[int, Field(ge=1, le=100)] = 30


def search_bank(result: AnalysisResult, filters: BankFilters) -> QuestionBank:
    papers = {paper.id: paper for paper in result.papers}
    families = {family.id: family for family in result.families}
    priorities = {row.topic_id: row.preparation_priority for row in result.topic_assessments}
    names = {topic.id: topic.title for topic in result.topics}
    children = {topic.id: topic.parent_id for topic in result.topics}
    included = {filters.topic_id} if filters.topic_id else set()
    while included:
        descendants = {key for key, parent in children.items() if parent in included}
        if descendants <= included:
            break
        included.update(descendants)

    query = normalized(filters.search).split()
    selected = []
    for question in result.questions:
        paper = papers[question.paper_id]
        priority = max((priorities.get(topic_id, 0) for topic_id in question.topic_ids), default=0)
        family = families.get(question.family_id)
        appearances = family.appearances if family else 0
        fields = " ".join([question.label, question.text, paper.session or "", *[names[key] for key in question.topic_ids]])
        if query and not all(term in normalized(fields) for term in query):
            continue
        if filters.year is not None and paper.year != filters.year:
            continue
        if filters.session and normalized(paper.session or "") != normalized(filters.session):
            continue
        if included and not included.intersection(question.topic_ids):
            continue
        if filters.kind and question.kind != filters.kind:
            continue
        if filters.min_marks is not None and (question.marks is None or question.marks < filters.min_marks):
            continue
        if filters.max_marks is not None and (question.marks is None or question.marks > filters.max_marks):
            continue
        if filters.family_id and filters.family_id != question.family_id:
            continue
        if filters.recurring is not None and filters.recurring != (appearances >= 2):
            continue
        if filters.relevance and filters.relevance != question.relevance:
            continue
        if filters.min_priority is not None and priority < filters.min_priority:
            continue
        metric = {
            "marks": -question.marks if question.marks is not None else float("inf"),
            "recurrence": -appearances,
            "session": normalized(paper.session or "") or _UNKNOWN_SORT,
            "topic": min((normalized(names[key]) for key in question.topic_ids), default=_UNKNOWN_SORT),
            "kind": question.kind,
            "family": normalized(family.title) if family else _UNKNOWN_SORT,
            "relevance": question.relevance,
            "priority": -priority,
            "oldest": paper.year or 9999,
            "newest": -(paper.year or 0),
        }[filters.sort]
        selected.append((metric, -(paper.year or 0), question.id, question))
    selected.sort(key=lambda row: row[:3])
    return QuestionBank(total=len(selected), items=[row[3] for row in selected[filters.offset: filters.offset + filters.limit]])
