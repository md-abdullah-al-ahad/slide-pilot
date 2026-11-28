"""Build and optionally enrich study actions using only a published analysis."""

from collections import defaultdict
import re
from typing import Literal

from pydantic import Field

from app.final_exam.adapters import ModelAssistant
from app.final_exam.models import AnalysisResult, Record, Source, Topic
from app.preparation.models import Depth, Guidance, PracticeQuestion, StudyAction


def distinct_sources(sources: list[Source], limit: int = 8) -> list[Source]:
    unique: dict[tuple, Source] = {}
    for item in sources:
        identity = item.document_id, item.page, item.first_line, item.last_line
        unique.setdefault(identity, item)
    return list(unique.values())[:limit]


def _quote(source: Source) -> str:
    value = " ".join(source.quote.split()).strip()
    return value[:200].rstrip() + ("…" if len(value) > 200 else "")


def recommend_questions(analysis: AnalysisResult) -> dict[str, list[PracticeQuestion]]:
    papers = {paper.id: paper for paper in analysis.papers}
    families = {family.id: family for family in analysis.families}
    members = {member.question_id: member.relation for family in analysis.families for member in family.members}
    parents = {question.parent_id for question in analysis.questions if question.parent_id}
    strengths = {assessment.topic_id: assessment.preparation_priority for assessment in analysis.topic_assessments}
    candidates: dict[str, list[PracticeQuestion]] = defaultdict(list)
    for question in analysis.questions:
        paper = papers.get(question.paper_id)
        if (not paper or paper.duplicate_of or not paper.complete or question.relevance != "current"
                or not paper.frequency_eligible or not question.topic_ids or question.id in parents):
            continue
        relation = members.get(question.id)
        family = families.get(question.family_id)
        role = "foundation" if question.kind in ("definition", "theory") else "exam_practice"
        if relation == "method_variant":
            role = "method_variant"
        item = PracticeQuestion(
            id=question.id, topic_ids=question.topic_ids, label=question.label, year=paper.year,
            session=paper.session, paper_name=paper.course_name or paper.course_code or "Past examination",
            text=question.text, kind=question.kind, marks=question.marks, family_id=question.family_id,
            family_relation=relation, appearances=family.appearances if family else 0, role=role,
            sources=distinct_sources(question.sources + question.visual_sources),
        )
        # Recommend shared problems once and keep their additional topic links.
        primary = min(question.topic_ids, key=lambda key: (-strengths.get(key, 0), key))
        candidates[primary].append(item)

    recommendations: dict[str, list[PracticeQuestion]] = {}
    for topic_id, items in candidates.items():
        items.sort(key=lambda item: (
            -item.appearances, item.role == "method_variant", item.role == "foundation",
            -(item.marks or 0), -(item.year or 0), item.id,
        ))
        main: list[PracticeQuestion] = []
        families_seen = set()
        for item in items:
            group = item.family_id or item.id
            if group not in families_seen:
                main.append(item)
                families_seen.add(group)
            if len(main) == 3:
                break
        foundation = next((item for item in items if item.role == "foundation" and item.id not in {q.id for q in main}
                           and (item.family_id or item.id) not in families_seen), None)
        if foundation and not any(item.role == "foundation" for item in main):
            main = [*main[:2], foundation]
        variant = next((item for item in items if item.role == "method_variant" and item.id not in {q.id for q in main}
                        and any(other.family_id == item.family_id and other.role != "method_variant" for other in main)), None)
        recommendations[topic_id] = [*main, *([variant] if variant else [])]
    return recommendations


def _actions(topic: Topic, sources: list[Source], material: bool, questions: list[PracticeQuestion]) -> list[StudyAction]:
    name = topic.title
    excerpt = _quote(sources[0])
    anchor = f" Start at the cited passage “{excerpt}”." if excerpt else ""
    if not material:
        study = (
            f"Use the syllabus entry for {name} to locate an explanation or example in your course material. "
            "Write down the exact definition or method and one open question before moving on."
        )
    elif topic.concept == "mathematical":
        study = f"Identify the formula or relation used for {name}. List its variables, units and assumptions, then explain how changing one input changes the result.{anchor}"
    elif topic.concept == "practical":
        study = f"Trace one documented application of {name}. Identify the inputs, procedure, expected output and one condition that would change the result.{anchor}"
    else:
        study = f"Explain {name} from the cited passage in your own words. Identify the conditions under which it applies and distinguish it from the closest related idea.{anchor}"
    actions = [StudyAction(category="understand", instruction=study,
                           completion=f"Explain {name} without looking and verify each claim against the source.", source_ids=[0])]
    if topic.concept == "mathematical":
        actions.append(StudyAction(
            category="memorize", instruction=f"Write the definition, symbols and assumptions for {name} on one recall card, using only the stated relations in the sources.",
            completion="Reproduce the relation from memory and name the condition under which it applies.", source_ids=[0],
        ))
        if any(question.kind == "derivation" for question in questions) or re.search(r"\b(?:derive|derivation|proof)\b", excerpt, re.I):
            actions.append(StudyAction(
                category="derive", instruction=f"Reproduce the derivation for {name} one line at a time. Mark the identity or assumption used at each transition.",
                completion="Recreate the derivation from a blank page and explain any skipped algebra.", source_ids=[0],
            ))
    elif topic.concept in ("theoretical", "unspecified"):
        actions.append(StudyAction(
            category="memorize", instruction=f"Turn the exact definition and qualifying conditions for {name} into two closed-book recall prompts.",
            completion="State the definition and give one example or counterexample with a justification.", source_ids=[0],
        ))
    else:
        actions.append(StudyAction(
            category="check", instruction=f"Repeat the documented {name} procedure with a changed input and explain which step or output changes.",
            completion="Explain the expected output and compare it with the documented case.", source_ids=[0],
        ))
    if questions:
        first = questions[0]
        actions.append(StudyAction(
            category="solve", instruction=f"Attempt question {first.label} from {first.year or first.paper_name} about {name}. Write the method before checking the source or your notes.",
            completion="Record the outcome and identify the first step you could not justify.", source_ids=[],
        ))
    return actions


class _ActionSuggestion(Record):
    category: Literal["understand", "memorize", "derive", "solve", "check"]
    instruction: str = Field(min_length=30, max_length=420)
    completion: str = Field(min_length=20, max_length=240)
    source_ids: list[int] = Field(min_length=1, max_length=4)
    anchor: str = Field(min_length=6, max_length=120)


class _TopicSuggestion(Record):
    topic_id: str
    complexity: Literal[1, 2, 3]
    depth_hint: Depth
    actions: list[_ActionSuggestion] = Field(min_length=1, max_length=3)


class _BatchSuggestion(Record):
    topics: list[_TopicSuggestion] = Field(min_length=1, max_length=10)


def _normalized(text: str) -> str:
    return " ".join(text.casefold().split())


def _valid_suggestions(result: _BatchSuggestion, selected: dict[str, Guidance]) -> bool:
    seen = set()
    location = re.compile(r"(?i)(?:https?://|/api/|\b(?:page|slide|chapter|figure|question)\s*#?\d)")
    for item in result.topics:
        current = selected.get(item.topic_id)
        if not current or item.topic_id in seen:
            return False
        seen.add(item.topic_id)
        for action in item.actions:
            if any(index < 0 or index >= len(current.sources) for index in action.source_ids):
                return False
            if location.search(action.instruction) or location.search(action.completion):
                return False
            anchor = _normalized(action.anchor)
            if not any(anchor in _normalized(current.sources[index].quote) for index in action.source_ids):
                return False
            if anchor not in _normalized(action.instruction):
                return False
    return True


def build_guidance(
    analysis: AnalysisResult, questions: dict[str, list[PracticeQuestion]], assistant: ModelAssistant | None = None,
) -> tuple[dict[str, Guidance], list[str]]:
    assessments = {item.topic_id: item for item in analysis.topic_assessments}
    prerequisites = {edge.topic_id for edge in analysis.prerequisites}
    guidance: dict[str, Guidance] = {}
    for topic in analysis.topics:
        assessment = assessments.get(topic.id)
        matches = list(assessment.matches) if assessment else []
        matches.sort(key=lambda match: {"explanation": 0, "worked_example": 1, "mention": 2}.get(match.relation, 3))
        material = [item.source for item in matches if item.relation in ("explanation", "worked_example", "mention")]
        sources = distinct_sources([*material[:4], topic.source])
        complexity = 3 if topic.concept == "mathematical" and topic.id in prerequisites else (2 if topic.concept != "unspecified" else 1)
        guidance[topic.id] = Guidance(
            topic_id=topic.id, complexity=complexity, sources=sources,
            actions=_actions(topic, sources, bool(material), questions.get(topic.id, [])),
        )
    if not assistant or not assistant.provider:
        return guidance, []

    ranked = sorted(analysis.topics, key=lambda item: (-assessments[item.id].academic_importance if item.id in assessments else 0, item.id))
    assisted = [topic for topic in ranked if any(source.quote for source in guidance[topic.id].sources)][:10]
    selected = {topic.id: guidance[topic.id] for topic in assisted}
    if not selected:
        return guidance, []
    assistant.remaining = min(assistant.remaining, 2)
    suggestion = assistant.infer(
        "Propose one to three concise study actions per useful topic grounded exclusively in the supplied quotations. "
        "Each action must explicitly quote a short exact anchor and name the supplying zero-based source IDs. "
        "Use no location numbers, links, or invented equations. Provide a test the student can use to check completion. "
        "Suggest depth and complexity only. Skip topics with insufficient evidence.",
        {"topics": [{
            "topic_id": topic.id, "title": topic.title, "concept": topic.concept,
            "sources": [{"id": index, "quote": source.quote} for index, source in enumerate(selected[topic.id].sources)],
        } for topic in assisted]}, _BatchSuggestion, accept=lambda result: _valid_suggestions(result, selected),
    )
    if not suggestion:
        return guidance, ["Optional model guidance was unavailable or unverified. The roadmap uses saved syllabus and exam evidence."]
    for topic in suggestion.topics:
        current = guidance[topic.topic_id]
        actions = [StudyAction(**action.model_dump(exclude={"anchor"})) for action in topic.actions]
        # Keep deterministic practice links and any essential derivation or recall actions.
        categories = {action.category for action in actions}
        actions.extend(action for action in current.actions if action.category not in categories)
        guidance[topic.topic_id] = current.model_copy(update={
            "complexity": topic.complexity, "depth_hint": topic.depth_hint, "actions": actions, "method": "assisted",
        })
    return guidance, []
