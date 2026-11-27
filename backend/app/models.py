"""Canonical immutable domain models for SlidePilot."""

from dataclasses import dataclass


@dataclass(frozen=True)
class SlideContent:
    """Normalized structural and textual representation of a single lecture slide."""

    slide_no: int
    title: str
    raw_text: str
    word_count: int
    bullet_count: int
    formula_token_count: int
    code_line_count: int
    key_terms: tuple[str, ...]
    is_boilerplate: bool


@dataclass(frozen=True)
class ParsedDeck:
    """Parsed lecture deck returned by a SlideSourceAdapter."""

    title: str
    source_format: str
    slides: tuple[SlideContent, ...]


@dataclass(frozen=True)
class CrossReference:
    """Directed prerequisite link from an earlier slide to a later dependent slide."""

    from_slide_no: int
    to_slide_no: int
    shared_terms: tuple[str, ...]
    score: float
    note: str


@dataclass(frozen=True)
class SlideAnalysis:
    """Deterministic rule evaluation and minute budget for a single slide."""

    slide_no: int
    title: str
    density_score: float
    syllabus_score: float
    depth_tier: str
    recommended_minutes: int
    allocated_minutes: int
    deferred: bool
    reason_tags: tuple[str, ...]


@dataclass(frozen=True)
class PhaseDraft:
    """Time-budgeted contiguous slide grouping produced before content synthesis."""

    phase_index: int
    slide_numbers: tuple[int, ...]
    allocated_minutes: int
    primary_depth: str
    cross_refs: tuple[CrossReference, ...]


@dataclass(frozen=True)
class PhaseContent:
    """Synthesized study guidance for a phase (validated against deterministic constraints)."""

    phase_title: str
    concepts_to_study: tuple[str, ...]
    what_to_focus: str
    what_to_skim: str
    self_check_questions: tuple[str, ...]


@dataclass(frozen=True)
class StudyPhase:
    """Persisted study phase combining deterministic budgeting with synthesized guidance."""

    id: str
    phase_index: int
    phase_title: str
    slide_numbers: tuple[int, ...]
    allocated_minutes: int
    primary_depth: str
    concepts_to_study: tuple[str, ...]
    what_to_focus: str
    what_to_skim: str
    cross_refs: tuple[CrossReference, ...]
    self_check_questions: tuple[str, ...]
    completed: bool = False
    confidence_rating: int | None = None


@dataclass(frozen=True)
class StudyPlan:
    """Complete generated and persisted phased study plan."""

    id: str
    title: str
    source_format: str
    study_mode: str
    retrieval_strategy: str
    available_minutes: int
    total_allocated_minutes: int
    created_at: str
    deck: ParsedDeck
    syllabus_text: str
    slide_analyses: tuple[SlideAnalysis, ...]
    phases: tuple[StudyPhase, ...]


@dataclass(frozen=True)
class ActivityEvent:
    """Audit event recorded by ProgressSubject observers."""

    id: str
    plan_id: str
    event_type: str
    message: str
    recorded_at: str
