"""Synthetic unit tests for snapshot-only preparation and calendar allocation."""

from datetime import date, time, timedelta

import pytest

from app.final_exam.models import (
    AnalysisResult, ExamHistory, Family, FamilyMember, MaterialMatch, Paper, Prerequisite,
    Question, ScoringPolicy, Source, Topic, TopicAssessment, TopicHistory,
)
from app.preparation.guidance import build_guidance, recommend_questions
from app.preparation.models import PreparationSettings
from app.preparation.scheduler import Progress, availability, build_schedule


DAY = date(2030, 1, 7)


@pytest.fixture
def snapshot():
    scope = Source(document_id="syllabus", page=1, first_line=2, last_line=2, quote="Signal transformations")
    lecture = Source(document_id="slides", page=7, quote="The filter output is y = x + 2 under constant gain.")
    paper = Source(document_id="paper", page=3, quote="Compute the filter output for x = 4.")
    old = Source(document_id="old-paper", page=2, quote="Compute the filter output for x = 5.")
    topics = [
        Topic(id="group", title="Signal theory", concept="theoretical", source=scope),
        Topic(id="sample", title="Sampling", parent_id="group", concept="mathematical", source=scope),
        Topic(id="filters", title="Filter output", parent_id="group", concept="mathematical", source=scope),
        Topic(id="pilot", title="Controller applications", concept="practical", source=scope),
    ]
    assessments = []
    for topic, academic, priority in zip(topics, (55, 65, 80, 50), (35, 54, 82, 36)):
        links = [] if topic.id == "pilot" else [MaterialMatch(topic_id=topic.id, relation="explanation", source=lecture)]
        assessments.append(TopicAssessment(topic_id=topic.id, coverage="complete" if links else "missing",
                                           matches=links, academic_importance=academic, preparation_priority=priority,
                                           academic_components={}, priority_components={}, evidence=[scope, lecture],
                                           recommendation="Review the source."))
    return AnalysisResult(
        syllabus_document_id="syllabus", syllabus_title="Synthetic syllabus", page_evidence=[], topics=topics,
        prerequisites=[Prerequisite(topic_id="filters", prerequisite_id="sample", source=lecture)],
        topic_assessments=assessments, outside_material=[],
        papers=[
            Paper(id="p1", document_id="paper", year=2024, complete=True, frequency_eligible=True),
            Paper(id="p2", document_id="old-paper", year=2022, complete=True, frequency_eligible=True),
            Paper(id="dupe", document_id="dupe", year=2024, complete=True, duplicate_of="p1", frequency_eligible=True),
        ],
        questions=[
            Question(id="q1", paper_id="p1", section_id="", label="1", text=paper.quote, kind="numerical",
                     marks=10, sources=[paper], relevance="current", topic_ids=["filters"], family_id="f"),
            Question(id="q2", paper_id="p2", section_id="", label="2", text=old.quote, kind="numerical",
                     marks=8, sources=[old], relevance="current", topic_ids=["filters"], family_id="f"),
            Question(id="q3", paper_id="p1", section_id="", label="3", text="State the definition of filter output.",
                     kind="definition", sources=[paper], relevance="current", topic_ids=["filters"]),
            Question(id="qcopy", paper_id="dupe", section_id="", label="1", text=paper.quote, kind="numerical",
                     marks=10, sources=[paper], relevance="current", topic_ids=["filters"], family_id="f"),
        ],
        families=[Family(id="f", title="Filter output", appearances=2, years=[2022, 2024], members=[
            FamilyMember(question_id="q1", relation="representative"),
            FamilyMember(question_id="q2", relation="method_variant"),
        ])],
        history=ExamHistory(frequency_papers=2, marks_papers=2, topic_history=[
            TopicHistory(topic_id="filters", papers=2, offered_marks=18, recurring_families=1, evidence=[paper, old]),
        ]),
        notices=[], scoring=ScoringPolicy(),
    )


def plan(snapshot, settings, progress=None):
    questions = recommend_questions(snapshot)
    guidance, warnings = build_guidance(snapshot, questions)
    return build_schedule(snapshot, settings, DAY, guidance, questions, progress or Progress(), warnings)


def test_comprehensive_schedule_varies_daily_capacity_and_orders_prerequisites(snapshot):
    settings = PreparationSettings(
        exam_date=DAY + timedelta(days=6), start_date=DAY, daily_minutes=130, session_minutes=26,
        weekday_minutes={0: 32}, date_minutes={DAY + timedelta(days=4): 41},
        unavailable_dates=[DAY + timedelta(days=2)],
    )
    schedule = plan(snapshot, settings, Progress(spent={DAY: 7}))
    assert schedule == plan(snapshot, settings, Progress(spent={DAY: 7}))
    assert schedule.strategy == "comprehensive"
    assert [day.available_minutes for day in schedule.days] == [32, 130, 0, 130, 41, 130]
    assert schedule.days[0].reserved_spent_minutes == 7
    assert schedule.scheduled_minutes <= schedule.available_minutes
    tasks = [task for day in schedule.days for task in day.tasks]
    assert tasks[0].topic_ids == ["sample"]
    assert max((item.date, item.start_minute) for item in tasks if item.kind == "study" and item.topic_ids == ["sample"]) < min(
        (item.date, item.start_minute) for item in tasks if item.kind == "study" and item.topic_ids == ["filters"])
    assert {"study", "practice", "revision", "final_revision"} <= {task.kind for task in tasks}
    assert all(task.date < settings.exam_date and 0 < task.minutes <= 26 and task.instructions for task in tasks)
    assert all(day.scheduled_minutes + day.reserved_spent_minutes <= day.available_minutes for day in schedule.days)
    assert len({task.id for task in tasks}) == len(tasks)
    by_topic = {topic.id: topic for topic in schedule.topics}
    assert by_topic["filters"].target_depth == "practice_intensive"
    assert by_topic["pilot"].coverage == "missing" and "locate" in by_topic["pilot"].guidance.actions[0].instruction
    assert schedule.questions[-1].role == "method_variant"
    assert [item.id for item in schedule.questions] == ["q1", "q3", "q2"]
    assert any(task.kind == "practice" and "q1" in task.question_ids for task in tasks)


def test_emergency_plan_keeps_deferred_topics_and_explains_risk(snapshot):
    settings = PreparationSettings(exam_date=DAY + timedelta(days=1), daily_minutes=16)
    schedule = plan(snapshot, settings)
    assert schedule.strategy == "emergency"
    assert schedule.scheduled_minutes <= 16
    assert len(schedule.topics) == len(snapshot.topics)
    assert any(row.status == "deferred" and row.academic_risk and row.exam_risk for row in schedule.topics)
    assert any(row.status == "reduced" for row in schedule.topics)


def test_dependency_cycles_and_missing_evidence_are_visible(snapshot):
    snapshot.papers = []
    snapshot.questions = []
    snapshot.families = []
    snapshot.history = ExamHistory()
    snapshot.prerequisites = [
        *snapshot.prerequisites,
        Prerequisite(topic_id="sample", prerequisite_id="filters", source=snapshot.topics[0].source),
        Prerequisite(topic_id="pilot", prerequisite_id="missing", source=snapshot.topics[0].source),
    ]
    schedule = plan(snapshot, PreparationSettings(exam_date=DAY + timedelta(days=2)))
    assert not schedule.questions
    assert any("cycle" in message for message in schedule.warnings)
    assert any("absent" in message for message in schedule.warnings)
    assert any("past papers" in message for message in schedule.warnings)
    assert {topic.id for topic in schedule.topics if topic.status == "deferred"} == {"sample", "filters", "pilot"}


def test_completed_topics_and_credit_are_reused(snapshot):
    settings = PreparationSettings(exam_date=DAY + timedelta(days=4), daily_minutes=200)
    progress = Progress(completed={"sample"}, credited_study={"filters": 25}, solved={"q1"}, weak={"filters"}, weak_questions={"q2"})
    schedule = plan(snapshot, settings, progress)
    topic = next(topic for topic in schedule.topics if topic.id == "filters")
    assert topic.credited_minutes == 25
    assert next(topic for topic in schedule.topics if topic.id == "sample").status == "completed"
    tasks = [task for day in schedule.days for task in day.tasks]
    assert not any(task.kind == "study" and "sample" in task.topic_ids for task in tasks)
    assert not any(task.kind == "practice" and "q1" in task.question_ids for task in tasks)
    assert any(task.kind == "practice" and "q2" in task.question_ids for task in tasks)


def test_calendar_validation_and_exam_day_is_excluded():
    with pytest.raises(ValueError, match="midnight"):
        PreparationSettings(exam_date=DAY, daily_start=time(23, 0), daily_minutes=90)
    with pytest.raises(ValueError, match="timezone"):
        PreparationSettings(exam_date=DAY, timezone="Unknown/Region")
    with pytest.raises(ValueError, match="preparation start"):
        PreparationSettings(exam_date=DAY, start_date=DAY + timedelta(days=1))
    assert availability(PreparationSettings(exam_date=DAY), DAY) == {}


@pytest.mark.parametrize(("daily", "strategy"), [(30, "high_yield"), (60, "balanced")])
def test_intermediate_time_profiles_keep_every_syllabus_topic(snapshot, daily, strategy):
    schedule = plan(snapshot, PreparationSettings(exam_date=DAY + timedelta(days=3), daily_minutes=daily))
    assert schedule.strategy == strategy
    assert {item.id for item in schedule.topics} == {item.id for item in snapshot.topics}
    assert schedule.scheduled_minutes <= daily * 3
    assert any(topic.status == "reduced" for topic in schedule.topics)
