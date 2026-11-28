"""Topic mapping and recurrence from bounded lexical and semantic candidates."""

from collections import defaultdict
import re
from typing import Literal

from pydantic import Field

from app.final_exam.adapters import ModelAssistant
from app.final_exam.evidence import Evidence
from app.final_exam.history import sitting_key
from app.final_exam.models import Family, FamilyMember, MaterialMatch, Paper, Question, Record, Topic
from app.final_exam.papers import normalized_action
from app.final_exam.text import Line, lines, normalized, phrase_in, source, stable_id
from app.retrieval.rag import rank_passages


class SemanticLink(Record):
    topic_ids: list[str] = Field(max_length=8)
    outside: bool
    anchor: str = Field(min_length=3, max_length=240)


class SemanticMaterial(Record):
    relation: Literal["explanation", "worked_example", "mention", "outside", "uncertain"]
    anchor: str = Field(min_length=3, max_length=240)


class ScopeDecision(Record):
    outside: bool
    anchor: str = Field(min_length=3, max_length=240)


class SemanticSimilarity(Record):
    relation: Literal["equivalent", "method_variant", "unrelated"]
    anchor_a: str = Field(min_length=3, max_length=180)
    anchor_b: str = Field(min_length=3, max_length=180)


def _anchor_in(anchor: str, text: str) -> bool:
    return phrase_in(normalized(anchor), normalized(text))


def _matches(topics: list[Topic], text: str) -> list[str]:
    text = normalized(text)
    matched = {topic.id for topic in topics if phrase_in(normalized(topic.title), text)}
    parents = {topic.id: topic.parent_id for topic in topics}
    for identifier in tuple(matched):
        parent = parents[identifier]
        while parent:
            matched.discard(parent)
            parent = parents.get(parent)
    return [topic.id for topic in topics if topic.id in matched]


def map_questions(
    questions: list[Question], topics: list[Topic], historical: list[Topic], model: ModelAssistant,
) -> None:
    titles = {topic.id: topic.title for topic in topics}
    for question in questions:
        if not normalized(question.text):
            continue
        lexical = _matches(topics, question.text)
        if lexical:
            question.topic_ids = lexical
            question.relevance = "current"
            question.mapping_method = "lexical"
            continue
        if _matches(historical, question.text):
            question.relevance = "outside"
            question.mapping_method = "historical"
            continue
        if not topics or not model.provider or len(normalized(question.text).split()) < 4:
            continue
        ranked = rank_passages(question.text, titles)
        candidates = dict(ranked[:10])
        if not candidates and len(titles) <= 25:
            candidates = titles
        if not candidates:
            continue
        response = model.infer(
            "Match the question to current syllabus topics from the supplied candidates. "
            "Choose all directly tested topics. Only mark outside if explicitly unrelated. "
            "An uncertain match has an empty ID list and outside false. Quote an exact anchor in the question.",
            {"question": question.text[:2500], "candidate_topics": candidates, "candidate_list_complete": len(candidates) == len(titles)},
            SemanticLink,
            accept=lambda item: (set(item.topic_ids) <= candidates.keys()
                                 and not (item.outside and item.topic_ids)
                                 and (not item.outside or len(candidates) == len(titles))
                                 and _anchor_in(item.anchor, question.text)),
        )
        if response and (response.topic_ids or response.outside):
            question.topic_ids = list(dict.fromkeys(response.topic_ids))
            question.relevance = "outside" if response.outside else "current"
            question.mapping_method = "semantic"


def _material_relation(anchor: Line, nearby: str, title: str) -> Literal["explanation", "worked_example", "mention"]:
    if re.search(r"\b(?:worked example|example|solution|exercise)\b", nearby, re.I):
        return "worked_example"
    explanation = re.search(r"\b(?:means|defined|because|method|formula|follows|measures|represents|describes|is|are)\b|[=∑∫]", nearby, re.I)
    if explanation and len(normalized(nearby).split()) > len(normalized(title).split()) + 4:
        return "explanation"
    if len(normalized(anchor.text).split()) > len(normalized(title).split()) + 12:
        return "explanation"
    return "mention"


def map_materials(
    documents: list[Evidence], topics: list[Topic], historical: list[Topic], model: ModelAssistant,
) -> tuple[dict[str, list[MaterialMatch]], list[MaterialMatch]]:
    result: dict[str, list[MaterialMatch]] = defaultdict(list)
    outside: list[MaterialMatch] = []
    unmatched: dict[str, tuple[str, list[Line]]] = {}
    topics_by_id = {topic.id: topic for topic in topics}
    for evidence in documents:
        for page in evidence.pages:
            if page.uncertain:
                continue
            page_lines = list(lines([page]))
            if not page_lines:
                continue
            document_id = evidence.document.id
            seen: set[str] = set()
            historical_match = False
            for index, entry in enumerate(page_lines):
                current = _matches(topics, entry.text)
                for identifier in current:
                    if identifier in seen:
                        continue
                    seen.add(identifier)
                    end = min(index + 2, len(page_lines) - 1)
                    snippet = " ".join(item.text.strip() for item in page_lines[index:end + 1])
                    relation = _material_relation(entry, snippet, topics_by_id[identifier].title)
                    result[identifier].append(MaterialMatch(
                        topic_id=identifier, relation=relation,
                        source=source(document_id, entry, page_lines[end], snippet),
                    ))
                explicit_outside = bool(re.search(r"\b(?:outside (?:the |current )*syllabus|not examinable)\b", entry.text, re.I))
                if not current and (explicit_outside or _matches(historical, entry.text)):
                    historical_match = True
                    outside.append(MaterialMatch(topic_id=None, relation="outside", source=source(document_id, entry)))
            if not seen and not historical_match:
                unmatched[f"{document_id}/{page.number}"] = document_id, page_lines

    if model.provider and unmatched:
        indexed = {key: " ".join(line.text for line in rows)[:2200] for key, (_, rows) in unmatched.items()}
        for topic in topics:
            if result[topic.id]:
                continue
            candidates = rank_passages(topic.title, indexed)[:2]
            for key, sample in candidates:
                response = model.infer(
                    "Is there a real explanation, worked example, passing mention, or uncertain relationship "
                    "between this passage and the syllabus topic? Quote an exact anchor.",
                    {"topic": topic.title, "passage": sample}, SemanticMaterial,
                    accept=lambda item: _anchor_in(item.anchor, sample),
                )
                if response and response.relation in ("explanation", "worked_example", "mention"):
                    document_id, rows = unmatched[key]
                    anchor_line = next((line for line in rows if _anchor_in(response.anchor, line.text)), None)
                    if anchor_line:
                        result[topic.id].append(MaterialMatch(
                            topic_id=topic.id, relation=response.relation, source=source(document_id, anchor_line),
                        ))
        if topics and len(topics) <= 25:
            explained = {(item.source.document_id, item.source.page) for links in result.values() for item in links}
            scope = [topic.title for topic in topics]
            candidates = [(key, sample) for key, sample in indexed.items() if len(normalized(sample).split()) >= 12]
            for key, sample in candidates[:6]:
                document_id, rows = unmatched[key]
                if (document_id, rows[0].page) in explained:
                    continue
                response = model.infer(
                    "Determine whether this material is outside every listed current syllabus topic. "
                    "Set outside false if a connection is plausible or evidence is too weak. Quote an exact anchor.",
                    {"current_syllabus": scope, "material": sample}, ScopeDecision,
                    accept=lambda item: _anchor_in(item.anchor, sample),
                )
                if response and response.outside:
                    anchor = next((line for line in rows if _anchor_in(response.anchor, line.text)), None)
                    if anchor:
                        outside.append(MaterialMatch(topic_id=None, relation="outside", source=source(document_id, anchor)))
    return dict(result), outside


def _signature(text: str, *, generalize_numbers: bool = False) -> tuple[str, ...]:
    # Retain mathematical symbols and values when deciding exact equivalence.
    words = re.findall(r"[^\W_]+|[=+*/×÷^∑∫√≤≥<−-]", text.casefold())
    if words:
        words[0] = normalized_action(text)
    if generalize_numbers:
        words = ["<number>" if word.isdigit() else word for word in words]
    return tuple(word for word in words if word not in {"a", "an", "the", "following", "please"})


def _candidate_relation(
    left: Question, right: Question, model: ModelAssistant,
) -> tuple[Literal["equivalent", "method_variant"], Literal["lexical", "semantic"]] | None:
    left_sig, right_sig = _signature(left.text), _signature(right.text)
    if len(left_sig) < 3 or len(right_sig) < 3:
        return None
    if left_sig == right_sig:
        return "equivalent", "lexical"
    left_general, right_general = _signature(left.text, generalize_numbers=True), _signature(right.text, generalize_numbers=True)
    if left_general == right_general and left.modality in ("numerical", "mixed") and right.modality in ("numerical", "mixed"):
        return "method_variant", "lexical"
    left_words, right_words = set(left_general), set(right_general)
    overlap = len(left_words & right_words) / len(left_words | right_words)
    if model.provider and overlap >= 0.30 and left.kind == right.kind:
        response = model.infer(
            "Determine whether the same answer and inputs satisfy both questions (equivalent), "
            "they exercise the same specific method with changed inputs (method_variant), or they are unrelated. "
            "Quote one exact anchor from each question. Mere shared topic is unrelated.",
            {"question_a": left.text[:2000], "question_b": right.text[:2000]}, SemanticSimilarity,
            accept=lambda item: _anchor_in(item.anchor_a, left.text) and _anchor_in(item.anchor_b, right.text),
        )
        if response and response.relation != "unrelated":
            # Distinct printed mathematical values cannot be identical problems.
            left_values = re.findall(r"\d+(?:\.\d+)?", left.text)
            right_values = re.findall(r"\d+(?:\.\d+)?", right.text)
            relation = "method_variant" if left_values and right_values and left_values != right_values else response.relation
            return relation, "semantic"
    return None


def build_families(papers: list[Paper], questions: list[Question], model: ModelAssistant) -> list[Family]:
    eligible = {paper.id: paper for paper in papers if paper.frequency_eligible}
    parent_ids = {question.parent_id for question in questions if question.parent_id}
    groups: dict[tuple[str, str], list[Question]] = defaultdict(list)
    members_by_id = {question.id: question for question in questions}
    for question in questions:
        if question.id in parent_ids or question.paper_id not in eligible:
            continue
        for topic_id in question.topic_ids or [""]:
            groups[(topic_id, question.kind)].append(question)

    related: dict[tuple[str, str], tuple[Literal["equivalent", "method_variant"], Literal["lexical", "semantic"]]] = {}
    compared: set[tuple[str, str]] = set()
    for group in groups.values():
        ordered = sorted(group, key=lambda item: (_signature(item.text, generalize_numbers=True), item.id))
        for index, question in enumerate(ordered):
            # Keep the lexical lookup bounded. Exact normalized relatives sort together.
            for other in ordered[index + 1:index + 25]:
                if question.paper_id == other.paper_id:
                    continue
                key = tuple(sorted((question.id, other.id)))
                if key not in compared:
                    compared.add(key)
                    if relation := _candidate_relation(question, other, model):
                        related[key] = relation
    adjacency: dict[str, set[str]] = defaultdict(set)
    for left, right in related:
        adjacency[left].add(right)
        adjacency[right].add(left)

    families: list[Family] = []
    assigned: set[str] = set()
    for identifier in sorted(adjacency, key=lambda key: (-len(adjacency[key]), key)):
        if identifier in assigned:
            continue
        chosen = [identifier]
        for candidate in sorted(adjacency[identifier] - assigned):
            if all(other in adjacency[candidate] for other in chosen):
                chosen.append(candidate)
        paper_ids = {members_by_id[member].paper_id for member in chosen}
        sittings = {sitting_key(eligible[paper_id]) for paper_id in paper_ids}
        if len(sittings) < 2:
            continue
        assigned.update(chosen)
        family_id = stable_id("family", *sorted(chosen))
        representative = members_by_id[identifier]
        family_members = [FamilyMember(question_id=identifier, relation="representative")]
        for member in chosen[1:]:
            relation, method = related[tuple(sorted((identifier, member)))]
            family_members.append(FamilyMember(question_id=member, relation=relation, method=method))
        years = sorted({eligible[paper_id].year for paper_id in paper_ids if eligible[paper_id].year is not None})
        for member in chosen:
            members_by_id[member].family_id = family_id
        families.append(Family(id=family_id, title=" ".join(representative.text.split())[:120],
                               members=family_members, appearances=len(sittings), years=years))
    return sorted(families, key=lambda item: (-item.appearances, item.title, item.id))
