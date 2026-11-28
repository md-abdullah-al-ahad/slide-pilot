"""Validated preparation settings, tasks, and progress contracts."""

from datetime import date, datetime, time
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, StringConstraints, model_validator

from app.final_exam.models import Record, Source, TopicHistory

Depth = Literal["skim", "core", "deep_dive", "practice_intensive"]
TaskKind = Literal["study", "practice", "revision", "final_revision", "mock_exam", "mock_review"]
TopicStatus = Literal["comprehensive", "reduced", "deferred", "completed"]
TaskStatus = Literal["completed", "missed", "pending"]
Outcome = Literal["solved", "partial", "stuck", "reviewed"]
Minutes = Annotated[int, Field(ge=0, le=720)]
Level = Annotated[int, Field(ge=0, le=5)]
Identifier = Annotated[str, StringConstraints(min_length=1, max_length=100)]


class PreparationSettings(Record):
    exam_date: date
    start_date: date | None = None
    timezone: str = Field(default="UTC", min_length=1, max_length=80)
    daily_start: time = time(8, 0)
    daily_minutes: Minutes = 120
    weekday_minutes: dict[Annotated[int, Field(ge=0, le=6)], Minutes] = Field(default_factory=dict, max_length=7)
    date_minutes: dict[date, Minutes] = Field(default_factory=dict, max_length=366)
    unavailable_dates: list[date] = Field(default_factory=list, max_length=366)
    session_minutes: int = Field(default=40, ge=10, le=120)

    @model_validator(mode="after")
    def check_calendar(self):
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Select a valid IANA timezone.") from exc
        if self.daily_start.tzinfo is not None or self.daily_start.second or self.daily_start.microsecond:
            raise ValueError("Study start must be a local time in hours and minutes.")
        remaining = 1440 - self.daily_start.hour * 60 - self.daily_start.minute
        if max(self.daily_minutes, *self.weekday_minutes.values(), *self.date_minutes.values(), 0) > remaining:
            raise ValueError("Study availability and starting time must fit before local midnight.")
        if self.start_date and not 0 <= (self.exam_date - self.start_date).days <= 366:
            raise ValueError("Choose a preparation start on or before the exam and within 366 days of it.")
        return self


class RoadmapRequest(Record):
    analysis_id: Identifier
    settings: PreparationSettings
    previous_revision_id: Identifier | None = None
    use_model: bool = False
    preparation: dict[Identifier, Level] = Field(default_factory=dict, max_length=300)
    completed_topics: list[Identifier] = Field(default_factory=list, max_length=300)
    include_mock_exams: int = Field(default=0, ge=0, le=5)
    mock_duration_minutes: int | None = Field(default=None, ge=15, le=360)
    include_mock_review_minutes: int = Field(default=30, ge=0, le=180)
    apply_simulation_outcomes: bool = True


class StudyAction(Record):
    category: Literal["understand", "memorize", "derive", "solve", "check"]
    instruction: str
    completion: str
    source_ids: list[int] = Field(default_factory=list)


class Guidance(Record):
    topic_id: str
    complexity: Literal[1, 2, 3]
    depth_hint: Depth | None = None
    sources: list[Source]
    actions: list[StudyAction]
    method: Literal["snapshot", "assisted"] = "snapshot"


class PracticeQuestion(Record):
    id: str
    topic_ids: list[str]
    label: str
    year: int | None
    session: str | None
    paper_name: str
    text: str
    kind: str
    marks: float | None
    family_id: str | None
    family_relation: str | None
    appearances: int
    role: Literal["foundation", "exam_practice", "method_variant"]
    sources: list[Source]


class PlannedTopic(Record):
    id: str
    title: str
    parent_id: str | None
    academic_importance: float
    exam_priority: float
    coverage: str
    prerequisite_ids: list[str]
    historical: TopicHistory
    preparation_level: Level | None = None
    target_depth: Depth
    scheduled_depth: Depth | None
    status: TopicStatus
    target_minutes: int
    scheduled_minutes: int
    credited_minutes: int
    explanation: str
    academic_risk: str | None = None
    exam_risk: str | None = None
    guidance: Guidance
    question_ids: list[str]


class ScheduledTask(Record):
    id: str
    date: date
    start_minute: int
    minutes: int
    kind: TaskKind
    depth: Depth | None
    topic_ids: list[str]
    title: str
    instructions: list[str]
    completion: str
    sources: list[Source]
    question_ids: list[str]


class PlanDay(Record):
    date: date
    available_minutes: int
    reserved_spent_minutes: int = 0
    scheduled_minutes: int
    tasks: list[ScheduledTask]


class RoadmapSchedule(Record):
    as_of: date
    strategy: Literal["comprehensive", "balanced", "high_yield", "emergency"]
    strategy_reason: str
    available_minutes: int
    scheduled_minutes: int
    topics: list[PlannedTopic]
    days: list[PlanDay]
    questions: list[PracticeQuestion]
    warnings: list[str]
    exam_insight: str | None = None
    exam_insight_sources: list[Source] = Field(default_factory=list)


class RevisionSummary(Record):
    id: str
    parent_id: str | None
    analysis_id: str
    number: int
    created_at: datetime
    change_summary: list[str]


class RoadmapRevision(RevisionSummary):
    settings: PreparationSettings
    schedule: RoadmapSchedule


class TaskUpdate(Record):
    status: TaskStatus
    actual_minutes: Minutes | None = None


class TopicUpdate(Record):
    completed: bool | None = None
    confidence: Level | None = None

    @model_validator(mode="after")
    def require_change(self):
        if not self.model_fields_set or self.model_fields_set == {"completed"} and self.completed is None:
            raise ValueError("Update topic completion or confidence.")
        return self


class AttemptInput(Record):
    attempt_id: Identifier
    question_id: Identifier
    outcome: Outcome
    note: str = Field(default="", max_length=600)


class TopicProgress(Record):
    topic_id: str
    title: str
    completed: bool
    confidence: Level | None
    updated_at: datetime


class TaskProgress(Record):
    revision_id: str
    task: ScheduledTask
    status: Literal["completed", "missed"]
    actual_minutes: int
    recorded_on: date
    updated_at: datetime


class QuestionAttempt(AttemptInput):
    topic_ids: list[str]
    question_label: str
    paper_year: int | None
    recorded_at: datetime


class ProgressMetrics(Record):
    completed_tasks: int
    total_tasks: int
    completed_topics: int
    total_topics: int
    attempted_questions: int
    scheduled_questions: int
    spent_minutes: int
    remaining_minutes: int
    missed_tasks: int
    weak_topic_ids: list[str]
    material_coverage: dict[str, int]


class RoadmapView(Record):
    revision: RoadmapRevision
    today: date
    topics: list[TopicProgress]
    task_progress: list[TaskProgress]
    attempts: list[QuestionAttempt]
    overview: ProgressMetrics
