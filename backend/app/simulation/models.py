"""Validated contracts for blueprints, practice sets, mock exams, sessions, and reviews."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.final_exam.models import Mark, QuestionKind, Record, Source

Identifier = Annotated[str, StringConstraints(min_length=1, max_length=120)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]

BlueprintOrigin = Literal["official", "historically_inferred", "insufficient"]
BlueprintSourceKind = Literal["official", "historically_inferred", "adjusted", "insufficient"]
PaperOrigin = Literal[
    "original_paper",
    "topic_practice",
    "family_practice",
    "weak_topics_practice",
    "high_priority_practice",
    "mixed_practice",
    "historical_mock",
    "ai_mock",
    "practice_fallback",
]
QuestionOrigin = Literal["historical", "ai_generated"]
SessionStatus = Literal["in_progress", "paused", "completed", "timed_out"]
ReviewOutcome = Literal["solved", "partial", "stuck", "unattempted"]


class BlueprintSubpart(Record):
    label: str
    marks: Mark | None = None
    preferred_kind: QuestionKind | None = None


class BlueprintSlot(Record):
    label: str
    marks: Mark | None = None
    compulsory: bool = False
    subparts: list[BlueprintSubpart] = Field(default_factory=list)
    preferred_topic_ids: list[str] = Field(default_factory=list)
    preferred_kind: QuestionKind | None = None


class BlueprintSection(Record):
    id: str
    title: Name
    selection_mode: Literal["all", "choose"]
    question_count: int = Field(ge=1, le=50)
    required_count: int = Field(ge=1, le=50)
    compulsory_labels: list[str] = Field(default_factory=list, max_length=50)
    marks_per_question: Mark | None = None
    total_offered_marks: Mark | None = None
    total_required_marks: Mark | None = None
    slots: list[BlueprintSlot] = Field(default_factory=list, max_length=50)


class ExamBlueprint(Record):
    id: str
    analysis_id: str
    title: str
    source_kind: BlueprintSourceKind
    origin_kind: BlueprintOrigin
    confirmed: bool
    duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    total_marks: Mark | None = None
    sections: list[BlueprintSection] = Field(default_factory=list)
    topic_marks_distribution: dict[str, float] = Field(default_factory=dict)
    question_type_distribution: dict[str, int] = Field(default_factory=dict)
    evidence_sources: list[Source] = Field(default_factory=list)
    supporting_paper_ids: list[str] = Field(default_factory=list)
    notices: list[str] = Field(default_factory=list)


class BlueprintAdjustmentRequest(Record):
    analysis_id: Identifier
    title: Name | None = None
    duration_minutes: int = Field(ge=10, le=1440)
    total_marks: Mark = Field(gt=0, le=10000)
    sections: list[BlueprintSection] = Field(min_length=1, max_length=20)
    topic_marks_distribution: dict[str, float] = Field(default_factory=dict, max_length=300)
    question_type_distribution: dict[str, int] = Field(default_factory=dict, max_length=20)


class ExamSubpart(Record):
    id: str
    label: str
    text: str = Field(min_length=1, max_length=30000)
    marks: Mark | None = None
    kind: QuestionKind = "other"
    modality: Literal["theory", "numerical", "mixed", "unknown"] = "unknown"
    topic_ids: list[str] = Field(default_factory=list)
    sources: list[Source] = Field(default_factory=list)
    visual_sources: list[Source] = Field(default_factory=list)


class ExamQuestion(Record):
    id: str
    section_id: str
    label: str
    text: str = Field(min_length=1, max_length=30000)
    marks: Mark | None = None
    compulsory: bool = False
    kind: QuestionKind = "other"
    modality: Literal["theory", "numerical", "mixed", "unknown"] = "unknown"
    topic_ids: list[str] = Field(default_factory=list)
    family_id: str | None = None
    origin: QuestionOrigin
    origin_label: str
    source_question_id: str | None = None
    subparts: list[ExamSubpart] = Field(default_factory=list)
    sources: list[Source] = Field(default_factory=list)
    visual_sources: list[Source] = Field(default_factory=list)


class ExamSectionSpec(Record):
    id: str
    title: str
    selection_mode: Literal["all", "choose"]
    required_count: int = Field(ge=1, le=50)
    compulsory_labels: list[str] = Field(default_factory=list)
    required_marks: Mark | None = None
    questions: list[ExamQuestion]


class ValidationCheck(Record):
    name: str
    passed: bool
    detail: str


class ValidationReport(Record):
    valid: bool
    semantic_checked: bool = False
    semantic_advisory: str | None = None
    checks: list[ValidationCheck] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class GeneratedExam(Record):
    id: str
    analysis_id: str
    blueprint_id: str | None = None
    mode: PaperOrigin
    title: str
    duration_minutes: int | None = None
    total_marks: Mark | None = None
    is_mock: bool
    contains_ai_questions: bool
    disclaimer: str
    sections: list[ExamSectionSpec]
    validation: ValidationReport
    fallback_for_mode: Literal["historical_mock", "ai_mock"] | None = None
    limitation_reason: str | None = None
    created_at: datetime


class ExamSummary(Record):
    id: str
    analysis_id: str
    mode: PaperOrigin
    title: str
    is_mock: bool
    contains_ai_questions: bool
    duration_minutes: int | None = None
    total_marks: Mark | None = None
    question_count: int
    created_at: datetime


class PracticeRequest(Record):
    analysis_id: Identifier
    kind: Literal["original_paper", "topic", "family", "weak_topics", "high_priority", "mixed"]
    paper_id: Identifier | None = None
    topic_ids: list[Identifier] = Field(default_factory=list, max_length=50)
    family_id: Identifier | None = None
    limit: int = Field(default=8, ge=1, le=30)
    duration_minutes: int | None = Field(default=None, ge=5, le=360)


class MockRequest(Record):
    analysis_id: Identifier
    mode: Literal["historical_mock", "ai_mock"]
    blueprint_id: Identifier | None = None
    use_model: bool = True
    allow_practice_fallback: bool = True


class QuestionResponseState(Record):
    question_id: str
    selected: bool = False
    attempted: bool = False
    marked_for_review: bool = False
    note: str = Field(default="", max_length=600)


class StartSessionRequest(Record):
    exam_id: Identifier


class SessionUpdateRequest(Record):
    action: Literal["save_progress", "pause", "resume", "complete", "time_out"] = "save_progress"
    responses: dict[str, QuestionResponseState] | None = None
    elapsed_seconds: int | None = Field(default=None, ge=0, le=86400)


class QuestionReviewInput(Record):
    question_id: Identifier
    outcome: ReviewOutcome
    self_assessed_marks: Mark | None = None
    time_spent_minutes: int | None = Field(default=None, ge=0, le=360)
    time_difficulty: bool = False
    weakness_note: str = Field(default="", max_length=600)
    weak_topic_ids: list[Identifier] = Field(default_factory=list, max_length=20)


class ReviewSubmitRequest(Record):
    outcomes: list[QuestionReviewInput] = Field(min_length=1, max_length=100)
    time_management_difficulty: bool = False
    time_management_note: str = Field(default="", max_length=600)
    conceptual_weaknesses: list[str] = Field(default_factory=list, max_length=20)
    sync_to_roadmap: bool = True
    use_model: bool = False


class FollowUpPractice(Record):
    topic_id: str
    topic_title: str
    reason: str
    question_ids: list[str] = Field(default_factory=list)
    sources: list[Source] = Field(default_factory=list)


class PostExamReview(Record):
    recorded_at: datetime
    assessment_basis: Literal["self_reported"] = "self_reported"
    disclaimer: str
    outcomes: list[QuestionReviewInput]
    self_reported_marks_earned: float | None = None
    self_reported_marks_possible: float | None = None
    solved_count: int = 0
    partial_count: int = 0
    stuck_count: int = 0
    unattempted_count: int = 0
    time_management_difficulty: bool = False
    time_management_note: str = ""
    conceptual_weaknesses: list[str] = Field(default_factory=list)
    weak_topic_ids: list[str] = Field(default_factory=list)
    weak_family_ids: list[str] = Field(default_factory=list)
    concepts_to_revise: list[str] = Field(default_factory=list)
    recommended_practice: list[FollowUpPractice] = Field(default_factory=list)
    priority_adjustments: dict[str, str] = Field(default_factory=dict)
    synced_to_roadmap: bool = False
    guidance_method: Literal["deterministic", "assisted"] = "deterministic"


class SimulationSession(Record):
    id: str
    course_id: str
    analysis_id: str
    exam_id: str
    exam: GeneratedExam
    status: SessionStatus
    duration_seconds: int | None = None
    elapsed_seconds: int = 0
    remaining_seconds: int | None = None
    started_at: datetime
    last_resumed_at: datetime | None = None
    completed_at: datetime | None = None
    responses: dict[str, QuestionResponseState] = Field(default_factory=dict)
    selected_marks: float = 0
    selection_valid: bool = True
    selection_errors: list[str] = Field(default_factory=list)
    review: PostExamReview | None = None


class SessionSummary(Record):
    id: str
    exam_id: str
    analysis_id: str
    title: str
    mode: PaperOrigin
    status: SessionStatus
    is_mock: bool
    contains_ai_questions: bool
    duration_minutes: int | None = None
    total_marks: Mark | None = None
    selected_marks: float = 0
    attempted_count: int = 0
    total_questions: int = 0
    has_review: bool = False
    started_at: datetime
    completed_at: datetime | None = None
