"""Validated evidence and published results for Final Exam Preparation."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
Mark = Annotated[float, Field(ge=0, le=10000, multiple_of=0.01)]
Year = Annotated[int, Field(ge=1900, le=2100)]
Concept = Literal["theoretical", "mathematical", "practical", "unspecified"]
QuestionKind = Literal["definition", "derivation", "comparison", "numerical", "problem_solving", "theory", "other"]
Relevance = Literal["current", "outside", "uncertain"]
Coverage = Literal["complete", "partial", "missing", "uncertain"]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Source(Record):
    document_id: str
    page: int = Field(ge=1)
    first_line: int | None = Field(default=None, ge=1)
    last_line: int | None = Field(default=None, ge=1)
    quote: str = Field(default="", max_length=500)


class Notice(Record):
    code: str
    message: str
    sources: list[Source] = Field(default_factory=list)
    target: str | None = None


class PageEvidence(Record):
    number: int = Field(ge=1)
    text: str = Field(max_length=150000)
    method: Literal["embedded", "ocr", "vision", "corrected", "unreadable"]
    uncertain: bool = False
    visual: bool = False


class Topic(Record):
    id: str
    title: Name
    parent_id: str | None = None
    concept: Concept = "unspecified"
    emphasis: Literal["standard", "core"] = "standard"
    source: Source


class Prerequisite(Record):
    topic_id: str
    prerequisite_id: str
    source: Source


class MaterialMatch(Record):
    topic_id: str | None
    relation: Literal["explanation", "worked_example", "mention", "outside", "uncertain"]
    source: Source


class SelectionRule(Record):
    mode: Literal["all", "choose", "unknown"] = "unknown"
    required: int | None = Field(default=None, ge=1, le=100)
    compulsory: list[str] = Field(default_factory=list, max_length=100)
    source: Source | None = None


class ExamSection(Record):
    id: str
    title: str
    rule: SelectionRule = Field(default_factory=SelectionRule)
    source: Source


class Paper(Record):
    id: str
    document_id: str
    year: Year | None = None
    session: Name | None = None
    course_code: Name | None = None
    course_name: Name | None = None
    duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    total_marks: Mark | None = None
    instructions: list[Source] = Field(default_factory=list)
    fields: dict[str, Source] = Field(default_factory=dict)
    sections: list[ExamSection] = Field(default_factory=list)
    rule: SelectionRule = Field(default_factory=SelectionRule)
    complete: bool = True
    duplicate_of: str | None = None
    frequency_eligible: bool = False
    marks_eligible: bool = False
    required_eligible: bool = False


class Question(Record):
    id: str
    paper_id: str
    section_id: str
    label: str
    parent_id: str | None = None
    text: str = Field(min_length=1, max_length=30000)
    marks: Mark | None = None
    marks_source: Source | None = None
    kind: QuestionKind = "other"
    modality: Literal["theory", "numerical", "mixed", "unknown"] = "unknown"
    compulsory: bool | None = None
    sources: list[Source] = Field(min_length=1)
    visual_sources: list[Source] = Field(default_factory=list)
    topic_ids: list[str] = Field(default_factory=list)
    relevance: Relevance = "uncertain"
    mapping_method: Literal["lexical", "semantic", "historical", "corrected", "unresolved"] = "unresolved"
    family_id: str | None = None


class FamilyMember(Record):
    question_id: str
    relation: Literal["representative", "equivalent", "method_variant"]
    method: Literal["lexical", "semantic"] = "lexical"


class Family(Record):
    id: str
    title: str
    members: list[FamilyMember]
    appearances: int
    years: list[int]


class TopicHistory(Record):
    topic_id: str
    question_count: int = 0
    papers: int = 0
    years: list[int] = Field(default_factory=list)
    offered_marks: float = 0
    required_min: float = 0
    required_max: float = 0
    marks_share: float = 0
    recurring_families: int = 0
    evidence: list[Source] = Field(default_factory=list)


class YearHistory(Record):
    year: int
    papers: int = 0
    questions: int = 0
    offered_marks: float = 0
    unallocated_marks: float = 0
    topics: list[TopicHistory] = Field(default_factory=list)


class ObservedStructure(Record):
    description: str
    paper_ids: list[str]
    sources: list[Source]


class ExamHistory(Record):
    frequency_papers: int = 0
    marks_papers: int = 0
    required_papers: int = 0
    offered_marks: float = 0
    unallocated_marks: float = 0
    topic_history: list[TopicHistory] = Field(default_factory=list)
    years: list[YearHistory] = Field(default_factory=list)
    question_types: dict[str, int] = Field(default_factory=dict)
    modalities: dict[str, int] = Field(default_factory=dict)
    co_occurrence: list[tuple[str, str, int]] = Field(default_factory=list)
    structures: list[ObservedStructure] = Field(default_factory=list)
    structure_inference: str | None = None


Weight = Annotated[float, Field(ge=0, le=100)]
RequiredWeight = Annotated[float, Field(gt=0, le=100)]


class ScoringPolicy(Record):
    version: Name = "phase2-v1"
    academic_baseline: Annotated[float, Field(ge=20, le=100)] = 40
    syllabus_emphasis: Weight = 25
    conceptual_role: Weight = 20
    prerequisites: Weight = 15
    academic_weight: RequiredWeight = 65
    historical_marks: Weight = 15
    recurrence: Weight = 12
    preparation_gap: Weight = 8


class TopicAssessment(Record):
    topic_id: str
    coverage: Coverage
    matches: list[MaterialMatch]
    academic_importance: float
    preparation_priority: float
    academic_components: dict[str, float]
    priority_components: dict[str, float]
    evidence: list[Source]
    recommendation: str


class AnalysisRequest(Record):
    syllabus_document_id: str | None = None
    preparation: dict[str, Annotated[int, Field(ge=0, le=5)]] = Field(default_factory=dict, max_length=300)
    scoring: ScoringPolicy = Field(default_factory=ScoringPolicy)


class TopicCorrection(Record):
    title: Name
    parent_id: str | None
    concept: Concept
    emphasis: Literal["standard", "core"]


class PageCorrection(Record):
    document_id: str
    page: int = Field(ge=1)
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150000)]


class QuestionCorrection(Record):
    marks: Mark | None
    topic_ids: list[str] = Field(max_length=30)
    relevance: Relevance


class Corrections(Record):
    topics: dict[str, TopicCorrection] = Field(default_factory=dict, max_length=300)
    pages: list[PageCorrection] = Field(default_factory=list, max_length=40)
    questions: dict[str, QuestionCorrection] = Field(default_factory=dict, max_length=300)


class PageStatus(Record):
    document_id: str
    page: int = Field(ge=1)
    method: Literal["embedded", "ocr", "vision", "corrected", "unreadable"]
    uncertain: bool
    visual: bool


class PracticeInsight(Record):
    text: str
    question_id: str
    topic_id: str
    sources: list[Source]


class AnalysisResult(Record):
    pipeline_version: str = "final-exam-v1"
    semantic_provider: str | None = None
    syllabus_document_id: str
    syllabus_title: str
    page_evidence: list[PageStatus]
    topics: list[Topic]
    prerequisites: list[Prerequisite]
    topic_assessments: list[TopicAssessment]
    outside_material: list[MaterialMatch]
    papers: list[Paper]
    questions: list[Question]
    families: list[Family]
    history: ExamHistory
    notices: list[Notice]
    scoring: ScoringPolicy
    preparation: dict[str, int] = Field(default_factory=dict)
    insight: PracticeInsight | None = None


class RunSummary(Record):
    id: str
    parent_id: str | None
    syllabus_document_id: str
    status: Literal["queued", "processing", "ready", "failed"]
    created_at: str
    error: str | None = None


class QuestionBank(Record):
    total: int
    items: list[Question]
