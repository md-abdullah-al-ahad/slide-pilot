"""Deterministic availability, dependency ordering and revision scheduling."""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from heapq import heappop, heappush
from zoneinfo import ZoneInfo

from app.final_exam.models import AnalysisResult, Source, Topic, TopicAssessment, TopicHistory
from app.final_exam.text import stable_id
from app.preparation.guidance import distinct_sources
from app.preparation.models import (
    Depth, Guidance, PlanDay, PlannedTopic, PracticeQuestion, PreparationSettings,
    RoadmapSchedule, ScheduledTask, TaskKind,
)

_DEPTHS: tuple[Depth, ...] = ("skim", "core", "deep_dive", "practice_intensive")
_STUDY = {"skim": 12, "core": 26, "deep_dive": 44, "practice_intensive": 38}
_PRACTICE = {"skim": 8, "core": 16, "deep_dive": 24, "practice_intensive": 35}


@dataclass
class Progress:
    preparation: dict[str, int] = field(default_factory=dict)
    completed: set[str] = field(default_factory=set)
    credited_study: dict[str, int] = field(default_factory=dict)
    credited_practice: dict[str, int] = field(default_factory=dict)
    spent: dict[date, int] = field(default_factory=dict)
    solved: set[str] = field(default_factory=set)
    weak: set[str] = field(default_factory=set)
    weak_questions: set[str] = field(default_factory=set)
    simulation_weak_topics: set[str] = field(default_factory=set)


def day_start(day: date, settings: PreparationSettings) -> datetime:
    return datetime.combine(day, settings.daily_start, ZoneInfo(settings.timezone)).astimezone(timezone.utc)


def availability(settings: PreparationSettings, as_of: date) -> dict[date, int]:
    start = max(settings.start_date or as_of, as_of)
    blocked = set(settings.unavailable_dates)
    by_day = {}
    for offset in range(max(0, min(366, (settings.exam_date - start).days))):
        day = start + timedelta(days=offset)
        if day in blocked:
            available = 0
        else:
            available = settings.date_minutes.get(day, settings.weekday_minutes.get(day.weekday(), settings.daily_minutes))
        # UTC durations preserve real minutes across daylight-saving transitions.
        if available:
            midnight = datetime.combine(day + timedelta(days=1), time(), ZoneInfo(settings.timezone)).astimezone(timezone.utc)
            available = min(available, max(0, int((midnight - day_start(day, settings)).total_seconds() // 60)))
        by_day[day] = available
    return by_day


class Calendar:
    def __init__(self, limits: dict[date, int], spent: dict[date, int], session_minutes: int) -> None:
        self.limits = limits
        self.spent = {day: min(minutes, spent.get(day, 0)) for day, minutes in limits.items()}
        self.free = {day: minutes - self.spent[day] for day, minutes in limits.items()}
        self.session = session_minutes
        self.tasks: dict[date, list[ScheduledTask]] = defaultdict(list)

    def book(self, minutes: int, earliest: date, allowance: int) -> list[tuple[date, int]]:
        result = []
        outstanding = min(minutes, allowance)
        for day, available in self.free.items():
            if day < earliest or available <= 0 or outstanding <= 0:
                continue
            used = min(available, outstanding)
            self.free[day] -= used
            outstanding -= used
            # Make sessions reasonably even when a topic crosses the preferred length.
            parts = (used + self.session - 1) // self.session
            quotient, remainder = divmod(used, parts)
            result.extend((day, quotient + int(index < remainder)) for index in range(parts))
        return result

    def append(
        self, day: date, minutes: int, kind: TaskKind, topics: list[PlannedTopic],
        title: str, instructions: list[str], completion: str, question_ids: list[str],
        source_ids: list[int] | None = None, practice_sources: list[Source] | None = None,
    ) -> None:
        existing = self.tasks[day]
        topic_ids = [topic.id for topic in topics]
        refs = []
        for topic in topics:
            if source_ids is None:
                refs.extend(topic.guidance.sources[:2])
            else:
                refs.extend(topic.guidance.sources[index] for index in source_ids)
        refs.extend(practice_sources or [])
        existing.append(ScheduledTask(
            id=stable_id("task", day.isoformat(), kind, *topic_ids, str(len(existing))),
            date=day, start_minute=self.spent[day] + sum(item.minutes for item in existing),
            minutes=minutes, kind=kind, depth=topics[0].scheduled_depth if len(topics) == 1 else None,
            topic_ids=topic_ids, title=title, instructions=instructions, completion=completion,
            sources=distinct_sources(refs, 10), question_ids=question_ids,
        ))

    def days(self) -> list[PlanDay]:
        return [PlanDay(
            date=day, available_minutes=limit, reserved_spent_minutes=self.spent[day],
            scheduled_minutes=sum(task.minutes for task in self.tasks[day]), tasks=self.tasks[day],
        ) for day, limit in self.limits.items()]


def _dependencies(analysis: AnalysisResult) -> dict[str, set[str]]:
    result: dict[str, set[str]] = {topic.id: set() for topic in analysis.topics}
    for edge in analysis.prerequisites:
        if edge.topic_id in result:
            result[edge.topic_id].add(edge.prerequisite_id)
    return result


def _order(
    topics: dict[str, Topic], dependencies: dict[str, set[str]], priorities: dict[str, float], completed: set[str],
) -> tuple[list[str], list[str]]:
    children: dict[str, set[str]] = defaultdict(set)
    remaining = {}
    for identifier, prerequisites in dependencies.items():
        active = (prerequisites & topics.keys()) - completed if identifier not in completed else set()
        remaining[identifier] = len(active)
        for parent in active:
            children[parent].add(identifier)

    # Find a stable topological traversal before propagating the priorities of
    # high-yield dependent topics back to the prerequisites that unlock them.
    def walk(weights: dict[str, float]) -> list[str]:
        waiting = dict(remaining)
        queue = []
        for key, count in waiting.items():
            if not count:
                heappush(queue, (-weights[key], topics[key].title.casefold(), key))
        result = []
        while queue:
            _, _, key = heappop(queue)
            result.append(key)
            for child in children[key]:
                waiting[child] -= 1
                if not waiting[child]:
                    heappush(queue, (-weights[child], topics[child].title.casefold(), child))
        return result

    traversal = walk(priorities)
    boosted = dict(priorities)
    for identifier in reversed(traversal):
        for parent in dependencies[identifier] & topics.keys():
            boosted[parent] = max(boosted[parent], boosted[identifier] - 0.01)
    ordered = walk(boosted)
    blocked = sorted(topics.keys() - set(ordered), key=lambda key: (topics[key].title.casefold(), key))
    return ordered + blocked, blocked


def _target(
    topic: Topic, score: TopicAssessment | None, guide: Guidance, questions: list[PracticeQuestion],
    level: int | None, weak: bool, prerequisite_leverage: bool,
) -> Depth:
    importance = score.academic_importance if score else 40
    priority = score.preparation_priority if score else 26
    active_practice = any(item.role != "foundation" for item in questions)
    if active_practice and (weak or priority >= 58 or any(item.appearances >= 2 for item in questions)):
        depth = "practice_intensive"
    elif guide.complexity == 3 or importance >= 72 or prerequisite_leverage or active_practice or weak:
        depth = "deep_dive"
    elif importance >= 48 or level is None or level <= 2:
        depth = "core"
    else:
        depth = "skim"
    if guide.depth_hint and _DEPTHS.index(guide.depth_hint) > _DEPTHS.index(depth):
        depth = guide.depth_hint
    return depth


def _capacity_strategy(available: int, full: int, usable_days: int) -> tuple[str, str]:
    if full == 0:
        return "comprehensive", "Current topic work is credited or already complete. Use remaining time for review."
    if available >= full:
        return "comprehensive", "The remaining calendar can accommodate the estimated study, practice and review."
    ratio = available / full
    if usable_days <= 1 or ratio < 0.25:
        return "emergency", "The remaining time supports a short review of essential prerequisites and the highest-yield concepts."
    if ratio < 0.6:
        return "high_yield", "The available time requires shorter sessions focused on evidenced exam priorities."
    return "balanced", "The remaining calendar supports broad coverage with reduced depth or practice on some topics."


def _reserve_revision(calendar: Calendar, total: int, need: int) -> tuple[tuple[date, int] | None, list[tuple[date, int]]]:
    days = [day for day, capacity in calendar.free.items() if capacity]
    if total < 30 or not days:
        return None, []
    last = days[-1]
    final_minutes = min(25, calendar.session, calendar.free[last], max(6, total // 10))
    calendar.free[last] -= final_minutes
    extra = min(max(0, need - final_minutes), total // 9)
    slots = []
    for day in reversed(days[1:]):
        used = min(calendar.free[day] // 3, extra, 12, calendar.session)
        if used >= 5:
            calendar.free[day] -= used
            extra -= used
            slots.append((day, used))
    return (last, final_minutes), list(reversed(slots))


def _make_topic(
    topic: Topic, score: TopicAssessment | None, report: TopicHistory, guide: Guidance,
    target: Depth, dependencies: set[str], questions: list[PracticeQuestion], progress: Progress,
    study: int, practice: int,
) -> PlannedTopic:
    credit = min(study, progress.credited_study.get(topic.id, 0)) + min(practice, progress.credited_practice.get(topic.id, 0))
    explanation = [
        f"Academic importance {score.academic_importance:g} and exam priority {score.preparation_priority:g}" if score else "Current syllabus topic",
        f"complexity {guide.complexity}/3",
    ]
    if dependencies:
        explanation.append("requires prior study of its confirmed prerequisites")
    if level := progress.preparation.get(topic.id):
        explanation.append(f"reported preparation {level}/5")
    elif topic.id in progress.preparation:
        explanation.append("reported preparation 0/5")
    if topic.id in progress.weak:
        explanation.append("weak practice or confidence signal")
    if report.recurring_families:
        explanation.append(f"{report.recurring_families} recurring families")
    return PlannedTopic(
        id=topic.id, title=topic.title, parent_id=topic.parent_id,
        academic_importance=score.academic_importance if score else 40,
        exam_priority=score.preparation_priority if score else 26,
        coverage=score.coverage if score else "uncertain", historical=report,
        prerequisite_ids=sorted(dependencies), preparation_level=progress.preparation.get(topic.id),
        target_depth=target, scheduled_depth=None, status="deferred", target_minutes=study + practice,
        scheduled_minutes=0, credited_minutes=credit, explanation=" · ".join(explanation),
        guidance=guide, question_ids=[item.id for item in questions],
    )


def _reserve_mocks(
    calendar: Calendar, count: int, mock_minutes: int, review_minutes: int, final_day: date | None,
) -> tuple[list[tuple[date, int, int]], list[str]]:
    if count <= 0:
        return [], []
    candidates = [day for day, cap in calendar.free.items() if cap >= 15]
    if len(candidates) > 1 and final_day in candidates:
        candidates = [day for day in candidates if day != final_day]
    if not candidates:
        return [], ["No study day has sufficient free minutes to schedule a timed mock examination."]
    # Prefer days later in the window with enough room for a full mock sitting.
    ordered = sorted(
        candidates,
        key=lambda day: (calendar.free[day] < mock_minutes, -day.toordinal()),
    )
    chosen_days = sorted(ordered[:count])
    reserved: list[tuple[date, int, int]] = []
    warnings: list[str] = []
    for day in chosen_days:
        free = calendar.free[day]
        mock_alloc = min(free, mock_minutes)
        if mock_alloc < 15:
            continue
        calendar.free[day] -= mock_alloc
        rev_alloc = min(calendar.free[day], review_minutes) if review_minutes > 0 else 0
        if rev_alloc < 5:
            rev_alloc = 0
        calendar.free[day] -= rev_alloc
        if mock_alloc < mock_minutes:
            warnings.append(
                f"Mock examination on {day.isoformat()} was shortened to {mock_alloc} minutes to fit daily availability."
            )
        reserved.append((day, mock_alloc, rev_alloc))
    if len(reserved) < count:
        warnings.append(f"Scheduled {len(reserved)} of {count} requested mock examinations due to calendar capacity.")
    return reserved, warnings


def build_schedule(
    analysis: AnalysisResult, settings: PreparationSettings, as_of: date, guidance: dict[str, Guidance],
    recommendations: dict[str, list[PracticeQuestion]], progress: Progress, guide_warnings: list[str] | None = None,
    *, include_mock_exams: int = 0, mock_duration_minutes: int | None = None, mock_review_minutes: int = 30,
) -> RoadmapSchedule:
    topics = {topic.id: topic for topic in analysis.topics}
    assessments = {item.topic_id: item for item in analysis.topic_assessments}
    historical = {item.topic_id: item for item in analysis.history.topic_history}
    dependencies = _dependencies(analysis)
    leverage = {key for prerequisites in dependencies.values() for key in prerequisites}
    warnings = list(guide_warnings or [])
    effective_weak = progress.weak | (progress.simulation_weak_topics & topics.keys())
    if any(key not in topics for prerequisites in dependencies.values() for key in prerequisites):
        warnings.append("A confirmed prerequisite is absent from this syllabus revision. Dependents remain deferred until it is resolved.")
    priority = {key: (assessments[key].preparation_priority if key in assessments else 26)
                + (12 if key in effective_weak else 0) + (5 - progress.preparation[key] if key in progress.preparation else 0)
                for key in topics}
    order, blocked = _order(topics, dependencies, priority, progress.completed)
    if blocked:
        warnings.append("A prerequisite cycle or conflicting chain blocks these topics: " + ", ".join(topics[key].title for key in blocked) + ".")
    if any(notice.code == "prerequisite_cycle" for notice in analysis.notices):
        warnings.append("Phase 2 flagged a conflicting prerequisite. Only confirmed edges are used by the schedule.")
    calendar = Calendar(availability(settings, as_of), progress.spent, settings.session_minutes)
    capacity = sum(calendar.free.values())
    if not capacity:
        warnings.append("There are no available study minutes before the examination under these settings.")
    if not analysis.history.frequency_papers:
        warnings.append("There are no eligible past papers. Practice uses verified study material and any available source-linked questions.")
    remaining_study, remaining_practice = {}, {}
    plans = {}
    for key in order:
        topic, guide = topics[key], guidance[key]
        score = assessments.get(key)
        questions = recommendations.get(key, [])
        depth = _target(topic, score, guide, questions, progress.preparation.get(key), key in effective_weak, key in leverage)
        baseline = _STUDY[depth] + 5 * (guide.complexity - 1)
        level = progress.preparation.get(key)
        if level is not None and level >= 4:
            baseline = max(10, baseline - 8)
        still_practice = any(item.id not in progress.solved for item in questions)
        practice = _PRACTICE[depth] if still_practice else (10 if guide.complexity >= 2 and not questions else 0)
        plan = _make_topic(topic, score, historical.get(key, TopicHistory(topic_id=key)), guide,
                           depth, dependencies[key], questions, progress, baseline, practice)
        plans[key] = plan
        if key in progress.completed:
            plan.status = "completed"
        remaining_study[key] = 0 if key in progress.completed else max(0, baseline - progress.credited_study.get(key, 0))
        remaining_practice[key] = 0 if key in progress.completed else max(0, practice - progress.credited_practice.get(key, 0))

    revision_need = min(40, max(12, len(topics) * 9)) if topics else 0
    full = sum(remaining_study.values()) + sum(remaining_practice.values()) + (revision_need if any(remaining_study.values()) else 0)
    strategy, reason = _capacity_strategy(capacity, full, sum(bool(minutes) for minutes in calendar.free.values()))
    final_slot, revision_slots = _reserve_revision(calendar, capacity, revision_need)
    mock_dur = mock_duration_minutes or min(120, max(30, settings.daily_minutes))
    mock_slots, mock_warnings = _reserve_mocks(
        calendar, include_mock_exams, mock_dur, mock_review_minutes, final_slot[0] if final_slot else None
    )
    warnings.extend(mock_warnings)
    practice_reserve = min(sum(remaining_practice.values()), capacity // (4 if strategy in ("comprehensive", "balanced") else 5))
    study_budget = max(0, sum(calendar.free.values()) - practice_reserve)
    ready: dict[str, date] = {key: as_of for key in progress.completed & topics.keys()}
    practice_used = defaultdict(int)
    blocked_set = set(blocked)
    for key in order:
        plan = plans[key]
        if plan.status == "completed":
            continue
        prerequisites = dependencies[key]
        if key in blocked_set or not prerequisites <= ready.keys():
            plan.academic_risk = "Confirmed prerequisite work is unresolved or could not fit before this topic."
            plan.exam_risk = "Questions depending on this topic may remain unpracticed."
            continue
        earliest = max((ready[item] for item in prerequisites), default=as_of)
        desired = remaining_study[key]
        cut = {"comprehensive": 1.0, "balanced": 0.85, "high_yield": 0.60, "emergency": 0.42}[strategy]
        requested = min(desired, max(5, round(desired * cut)))
        slots = calendar.book(requested, earliest, study_budget)
        used = sum(minutes for _, minutes in slots)
        study_budget -= used
        plan.scheduled_minutes += used
        if used or desired == 0:
            plan.scheduled_depth = _DEPTHS[max(0, _DEPTHS.index(plan.target_depth) - (0 if used >= desired else (1 if used * 2 >= desired else 2)))]
        # A partial block never unlocks a confirmed dependent. A selected
        # reduced block may unlock it only after a minimum core introduction.
        floor = min(desired, 12)
        if desired == 0 or (used == requested and used >= floor):
            ready[key] = slots[-1][0] if slots else earliest
        actions = [action for action in plan.guidance.actions if action.category != "solve"]
        for index, (day, minutes) in enumerate(slots):
            selection = ([actions[min(index, len(actions) - 1)]] if len(slots) > 1 or plan.scheduled_depth == "skim"
                         else actions[:3])
            calendar.append(day, minutes, "study", [plan], f"Study {plan.title}",
                            [item.instruction for item in selection], " ".join(item.completion for item in selection), [],
                            sorted({source_id for item in selection for source_id in item.source_ids}))

    question_index = {question.id: question for questions in recommendations.values() for question in questions}
    for key in order:
        plan = plans[key]
        if plan.status == "completed" or key not in ready or not remaining_practice[key]:
            continue
        choices = [item for item in recommendations.get(key, []) if item.id not in progress.solved]
        choices.sort(key=lambda item: (item.id not in progress.weak_questions, item.role == "foundation"))
        requested = remaining_practice[key]
        if strategy in ("high_yield", "emergency"):
            requested = min(requested, 15 if strategy == "high_yield" else 8)
        slots = calendar.book(requested, ready[key], requested)
        if slots:
            used = sum(minutes for _, minutes in slots)
            plan.scheduled_minutes += used
            practice_used[key] = used
            next_question = 0
            for day, minutes in slots:
                count = max(1, minutes // 12)
                chosen = choices[next_question:next_question + count]
                next_question += len(chosen)
                if chosen:
                    instructions = [
                        f"Solve question {question.label} from {question.year or question.paper_name} without notes. "
                        f"Start from the prompt: “{' '.join(question.text.split())[:150]}”"
                        for question in chosen
                    ]
                    if any(question.role == "method_variant" for question in chosen):
                        instructions.append("Compare the changed inputs with the representative question and identify which steps stay the same.")
                    completion = "Log each outcome and identify the first step you could not justify."
                else:
                    instructions = [
                        f"Use the cited source for {plan.title} to recreate a worked example or outline its method. "
                        "Change one input or assumption and predict what the source implies."
                    ]
                    completion = "Explain the changed result and check it against the cited rule or example."
                calendar.append(day, minutes, "practice", [plan], f"Practice {plan.title}", instructions, completion,
                                [question.id for question in chosen],
                                practice_sources=[ref for question in chosen for ref in question.sources])

    for key in order:
        plan = plans[key]
        if plan.status == "completed":
            continue
        original_need = remaining_study[key] + remaining_practice[key]
        if key in ready and plan.scheduled_minutes >= original_need:
            plan.status = "comprehensive"
            plan.scheduled_depth = plan.target_depth
        elif plan.scheduled_minutes or plan.credited_minutes:
            plan.status = "reduced"
            if plan.scheduled_depth == "practice_intensive" and practice_used[key] < remaining_practice[key]:
                plan.scheduled_depth = "deep_dive"
            plan.academic_risk = plan.academic_risk or "The available block leaves less time for recall, derivation or checking examples than estimated."
            plan.exam_risk = ("Some recommended exam practice remains unscheduled." if practice_used[key] < remaining_practice[key]
                              else "A briefer study block may leave gaps when the question changes assumptions.")
        else:
            plan.academic_risk = plan.academic_risk or "This current syllabus topic remains unstudied in the available schedule."
            plan.exam_risk = plan.exam_risk or "A question from this topic would require preparation beyond the current schedule."
    eligible = [plans[key] for key in order if key in ready]
    eligible.sort(key=lambda topic: (topic.id not in effective_weak, -priority[topic.id], topic.id))
    reviewed = set()
    for day, minutes in revision_slots:
        selection = next((topic for topic in eligible if ready[topic.id] <= day and topic.id not in reviewed), None)
        if selection is None:
            continue
        reviewed.add(selection.id)
        weak_items = [question_index[key] for key in selection.question_ids if key in progress.weak_questions]
        instructions = [f"Recall the defining conditions and key relation or definition for {selection.title} without notes, then check the cited passage."]
        if weak_items:
            instructions.append(f"Retry question {weak_items[0].label} and explain which step caused difficulty on your previous attempt.")
        calendar.append(day, minutes, "revision", [selection], f"Review {selection.title}", instructions,
                        "Correct any missing condition, symbol or step in your recall notes.",
                        [weak_items[0].id] if weak_items else [], practice_sources=weak_items[0].sources if weak_items else None)
    if mock_slots:
        priority_topics = sorted(
            plans.values(),
            key=lambda topic: (topic.id not in effective_weak, -priority[topic.id], topic.id),
        )[:4]
        for idx, (day, mock_min, rev_min) in enumerate(mock_slots, 1):
            calendar.append(
                day,
                mock_min,
                "mock_exam",
                priority_topics,
                f"Timed mock examination #{idx}",
                [
                    "Open Examination Simulation and generate or start a timed mock examination matching your confirmed blueprint.",
                    "Solve mathematical problems and structured answers on physical paper under strict timer discipline.",
                ],
                "Complete the simulation and record question-selection, attempted status, and self-assessed outcomes.",
                [],
            )
            if rev_min:
                calendar.append(
                    day,
                    rev_min,
                    "mock_review",
                    priority_topics,
                    f"Post-examination review #{idx}",
                    [
                        "Log solved, partial, and stuck outcomes for each selected question in Post-Exam Review.",
                        "Identify time-management gaps and conceptual weaknesses, then sync adjustments to your roadmap.",
                    ],
                    "Update weak-topic priorities and schedule follow-up drills for missed or partial items.",
                    [],
                )
    if final_slot and eligible:
        day, minutes = final_slot
        # Revisit all prepared concepts when the budget permits. Prioritize
        # weak topics if more topics are ready than the final session can hold.
        chosen = [topic for topic in eligible if ready[topic.id] <= day][:max(1, minutes // 4)]
        if chosen:
            names = ", ".join(topic.title for topic in chosen)
            weak_question = next((question_index[key] for topic in chosen for key in topic.question_ids
                                  if key in progress.weak_questions), None)
            instructions = [
                f"Without notes, write the definitions, assumptions and formula cues for {names}.",
                "Check the citations. Revisit any step you cannot justify and mark it for last-minute review.",
            ]
            if weak_question:
                instructions.append(f"Recall the first uncertain step in question {weak_question.label} and state the method you would try next.")
            calendar.append(day, minutes, "final_revision", chosen, "Final examination review", instructions,
                            "Produce a corrected closed-book recall sheet and identify any remaining gaps.",
                            [weak_question.id] if weak_question else [],
                            practice_sources=weak_question.sources if weak_question else None)

    days = calendar.days()
    insight = analysis.history.structure_inference
    insight_sources = analysis.history.structures[0].sources if insight and analysis.history.structures else []
    if analysis.insight:
        insight = " ".join(item for item in (insight, analysis.insight.text) if item)
        insight_sources = distinct_sources(insight_sources + analysis.insight.sources)
    return RoadmapSchedule(
        as_of=as_of, strategy=strategy, strategy_reason=reason, available_minutes=capacity,
        scheduled_minutes=sum(day.scheduled_minutes for day in days), topics=[plans[key] for key in order],
        days=days, questions=list(question_index.values()), warnings=warnings,
        exam_insight=insight, exam_insight_sources=insight_sources,
    )
