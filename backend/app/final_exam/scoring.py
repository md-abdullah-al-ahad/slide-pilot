"""Versioned academic importance and preparation priority scoring."""

from collections import Counter, defaultdict
import re

from app.final_exam.models import ExamHistory, MaterialMatch, Prerequisite, ScoringPolicy, Topic, TopicAssessment


def _scaled(weight: float, signal: float, total: float, available: float = 100) -> float:
    return weight * signal * available / total if total else 0


def assess_topics(
    topics: list[Topic], prerequisites: list[Prerequisite], materials: dict[str, list[MaterialMatch]],
    history: ExamHistory, preparation: dict[str, int], policy: ScoringPolicy, materials_uncertain: bool,
) -> list[TopicAssessment]:
    children: dict[str, list[str]] = defaultdict(list)
    for topic in topics:
        if topic.parent_id:
            children[topic.parent_id].append(topic.id)
    coverage = {}
    prerequisite_use = Counter(edge.prerequisite_id for edge in prerequisites)
    statistics = {record.topic_id: record for record in history.topic_history}

    def topic_coverage(topic_id: str) -> str:
        if topic_id not in coverage:
            links = materials.get(topic_id, [])
            descendants = [topic_coverage(child) for child in children[topic_id]]
            substantive = any(item.relation in ("explanation", "worked_example") for item in links)
            if descendants and all(value == "complete" for value in descendants):
                result = "complete"
            elif descendants and (links or any(value in ("complete", "partial") for value in descendants)):
                result = "partial"
            elif substantive:
                result = "complete"
            elif links:
                result = "partial"
            elif materials_uncertain:
                result = "uncertain"
            else:
                result = "missing"
            coverage[topic_id] = result
        return coverage[topic_id]

    academic_weights = policy.syllabus_emphasis + policy.conceptual_role + policy.prerequisites
    priority_weights = policy.academic_weight + policy.historical_marks + policy.recurrence + policy.preparation_gap
    assessments: list[TopicAssessment] = []
    for topic in topics:
        evidenced_role = bool(re.search(r"\b(?:fundamentals?|foundations?|principles?|definitions?|core)\b", topic.title, re.I))
        academic_ceiling = 100 - policy.academic_baseline
        academic = {
            "current_syllabus_baseline": policy.academic_baseline,
            "syllabus_emphasis": _scaled(policy.syllabus_emphasis, 1 if topic.emphasis == "core" else 0.45, academic_weights, academic_ceiling),
            "conceptual_role": _scaled(policy.conceptual_role, 1 if evidenced_role else 0.4, academic_weights, academic_ceiling),
            "prerequisite_leverage": _scaled(policy.prerequisites, min(prerequisite_use[topic.id] / 3, 1), academic_weights, academic_ceiling),
        }
        importance = sum(academic.values())
        historical = statistics[topic.id]
        family_signal = min(historical.recurring_families / 3, 1)
        frequency_signal = historical.papers / history.frequency_papers if history.frequency_papers else 0
        priority = {
            "academic_importance": _scaled(policy.academic_weight, importance / 100, priority_weights),
            "historical_marks": _scaled(policy.historical_marks, historical.marks_share * min(history.marks_papers / 3, 1), priority_weights),
            "recurrence": _scaled(policy.recurrence, ((family_signal + frequency_signal) / 2) * min(history.frequency_papers / 3, 1), priority_weights),
            "preparation_gap": _scaled(policy.preparation_gap, (5 - preparation[topic.id]) / 5 if topic.id in preparation else 0, priority_weights),
        }
        links = materials.get(topic.id, [])
        evidence = (
            [topic.source] + [edge.source for edge in prerequisites if edge.prerequisite_id == topic.id]
            + historical.evidence[:4] + [item.source for item in links[:3]]
        )
        state = topic_coverage(topic.id)
        if historical.recurring_families:
            recommendation = "Practice the recurring question families and inspect their original variations."
        elif historical.papers:
            recommendation = "Review the topic and attempt the source-linked past questions that test it."
        elif state in ("missing", "uncertain"):
            recommendation = "Locate material for this syllabus topic and confirm the coverage gap."
        else:
            recommendation = "Study the cited material and check understanding against the syllabus."
        assessments.append(TopicAssessment(
            topic_id=topic.id, coverage=state, matches=links[:30], academic_importance=round(importance, 2),
            preparation_priority=round(sum(priority.values()), 2),
            academic_components={name: round(value, 2) for name, value in academic.items()},
            priority_components={name: round(value, 2) for name, value in priority.items()},
            evidence=evidence, recommendation=recommendation,
        ))
    return sorted(assessments, key=lambda item: (-item.preparation_priority, -item.academic_importance, item.topic_id))
