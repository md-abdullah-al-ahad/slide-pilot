"""Pydantic v2 OpenAPI request and response schemas for SlidePilot."""

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    version: str
    synthesizer_mode: str
    total_plans: int


class CrossReferenceSchema(BaseModel):
    from_slide_no: int
    to_slide_no: int
    shared_terms: list[str]
    score: float
    note: str


class SlideAnalysisSchema(BaseModel):
    slide_no: int
    title: str
    density_score: float
    syllabus_score: float
    depth_tier: str
    recommended_minutes: int
    allocated_minutes: int
    deferred: bool
    reason_tags: list[str]


class StudyPhaseSchema(BaseModel):
    id: str
    phase_index: int
    phase_title: str
    slide_numbers: list[int]
    allocated_minutes: int
    primary_depth: str
    concepts_to_study: list[str]
    what_to_focus: str
    what_to_skim: str
    cross_refs: list[CrossReferenceSchema]
    self_check_questions: list[str]
    completed: bool
    confidence_rating: int | None = None


class StudyPlanSummarySchema(BaseModel):
    id: str
    title: str
    source_format: str
    study_mode: str
    retrieval_strategy: str
    available_minutes: int
    total_allocated_minutes: int
    total_slides: int
    total_phases: int
    completed_phases: int
    completion_pct: float
    remaining_minutes: int
    created_at: str


class StudyPlanResponseSchema(BaseModel):
    id: str
    title: str
    source_format: str
    study_mode: str
    retrieval_strategy: str
    available_minutes: int
    total_allocated_minutes: int
    created_at: str
    syllabus_text: str
    completed_phases: int
    total_phases: int
    completion_pct: float
    remaining_minutes: int
    low_confidence_phase_ids: list[str]
    slide_analyses: list[SlideAnalysisSchema]
    phases: list[StudyPhaseSchema]


class RebudgetRequestSchema(BaseModel):
    available_minutes: int = Field(ge=15, le=360)
    study_mode: str
    retrieval_strategy: str | None = None


class PhaseProgressUpdateSchema(BaseModel):
    completed: bool | None = None
    confidence_rating: int | None = Field(default=None, ge=1, le=5)


class ActivityEventSchema(BaseModel):
    id: str
    plan_id: str
    event_type: str
    message: str
    recorded_at: str


class DeleteResponseSchema(BaseModel):
    deleted: bool
