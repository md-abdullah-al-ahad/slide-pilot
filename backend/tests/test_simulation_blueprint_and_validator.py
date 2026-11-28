"""Unit tests for blueprints, mock validation invariants, and provider failure handling."""

from datetime import datetime, timezone
import json

import pytest

from app.final_exam.adapters import ModelAssistant, ProviderFailure
from app.final_exam.models import (
    AnalysisResult,
    ExamHistory,
    ExamSection,
    MaterialMatch,
    ObservedStructure,
    PageEvidence,
    PageStatus,
    Paper,
    Question,
    ScoringPolicy,
    SelectionRule,
    Source,
    Topic,
    TopicAssessment,
)
from app.final_exam.storage import ExamStore
from app.simulation.blueprint import build_blueprint, validate_and_apply_adjustment
from app.simulation.generator import generate_ai_mock, generate_historical_mock
from app.simulation.models import (
    BlueprintAdjustmentRequest,
    BlueprintSection,
    BlueprintSlot,
    ExamBlueprint,
    ExamQuestion,
    ExamSectionSpec,
    ExamSubpart,
)
from app.simulation.validator import validate_exam
from app.workspace.library import CourseLibrary

NOW = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)


def _analysis_fixture() -> AnalysisResult:
    src_syl = Source(document_id="syl", page=1, first_line=1, last_line=1, quote="Sampling and Quantization")
    src_lec = Source(document_id="lec", page=1, first_line=1, last_line=2, quote="Sampling converts continuous signals with x = 2.")
    src_p1 = Source(document_id="p1", page=1, first_line=4, last_line=6, quote="Compute sampling output x = 4.")
    src_p2 = Source(document_id="p2", page=1, first_line=4, last_line=6, quote="Derive quantization noise for b = 8.")
    topics = [
        Topic(id="t-samp", title="Sampling", concept="mathematical", emphasis="core", source=src_syl),
        Topic(id="t-quant", title="Quantization", concept="mathematical", source=src_syl),
        Topic(id="t-spec", title="Spectral analysis", concept="theoretical", source=src_syl),
    ]
    assessments = [
        TopicAssessment(
            topic_id=t.id, coverage="complete",
            matches=[MaterialMatch(topic_id=t.id, relation="explanation", source=src_lec)],
            academic_importance=75, preparation_priority=80,
            academic_components={}, priority_components={}, evidence=[src_syl, src_lec], recommendation="Study.",
        )
        for t in topics
    ]
    p1 = Paper(
        id="paper-1", document_id="p1", year=2023, session="Spring", duration_minutes=120, total_marks=30,
        sections=[
            ExamSection(id="sA", title="Section A", rule=SelectionRule(mode="all", source=src_p1), source=src_p1),
            ExamSection(id="sB", title="Section B", rule=SelectionRule(mode="choose", required=1, compulsory=[], source=src_p1), source=src_p1),
        ],
        complete=True, frequency_eligible=True, marks_eligible=True, required_eligible=True,
    )
    p2 = Paper(
        id="paper-2", document_id="p2", year=2024, session="Spring", duration_minutes=120, total_marks=30,
        sections=[
            ExamSection(id="sA2", title="Section A", rule=SelectionRule(mode="all", source=src_p2), source=src_p2),
            ExamSection(id="sB2", title="Section B", rule=SelectionRule(mode="choose", required=1, compulsory=[], source=src_p2), source=src_p2),
        ],
        complete=True, frequency_eligible=True, marks_eligible=True, required_eligible=True,
    )
    p3 = Paper(
        id="paper-3", document_id="p2", year=2022, session="Fall", duration_minutes=120, total_marks=20,
        complete=False, frequency_eligible=False, marks_eligible=False, required_eligible=False,
    )
    questions = [
        Question(
            id="q1", paper_id="paper-1", section_id="sA", label="1", text="Sampling breakdown", marks=10,
            kind="other", compulsory=True, sources=[src_p1], topic_ids=["t-samp"], relevance="current",
        ),
        Question(
            id="q1a", paper_id="paper-1", section_id="sA", label="1.a", parent_id="q1",
            text="Define Nyquist sampling rate clearly.", marks=4, kind="definition", sources=[src_p1],
            topic_ids=["t-samp"], relevance="current",
        ),
        Question(
            id="q1b", paper_id="paper-1", section_id="sA", label="1.b", parent_id="q1",
            text="Compute Nyquist frequency for f = 10 Hz.", marks=6, kind="numerical", modality="numerical",
            sources=[src_p1], topic_ids=["t-samp"], relevance="current",
        ),
        Question(
            id="q2", paper_id="paper-1", section_id="sB", label="2",
            text="Derive quantization noise variance for step size d = 2.", marks=20,
            kind="derivation", modality="mixed", compulsory=False, sources=[src_p1],
            topic_ids=["t-quant"], relevance="current",
        ),
        Question(
            id="q3", paper_id="paper-1", section_id="sB", label="3",
            text="Explain spectral leakage and windowing tradeoffs.", marks=20,
            kind="theory", modality="theory", compulsory=False, sources=[src_p1],
            topic_ids=["t-spec"], relevance="current",
        ),
        Question(
            id="q4", paper_id="paper-2", section_id="sA2", label="1",
            text="Calculate sampling interval for signal bandwidth 50 Hz.", marks=10,
            kind="numerical", modality="numerical", compulsory=True, sources=[src_p2],
            topic_ids=["t-samp"], relevance="current",
        ),
        Question(
            id="q5", paper_id="paper-2", section_id="sB2", label="2",
            text="Solve signal-to-quantization-noise ratio for b = 8 bits.", marks=20,
            kind="numerical", modality="numerical", compulsory=False, sources=[src_p2],
            topic_ids=["t-quant"], relevance="current",
        ),
        Question(
            id="q6", paper_id="paper-2", section_id="sB2", label="3",
            text="Compare uniform and non-uniform quantization schemes.", marks=20,
            kind="comparison", modality="theory", compulsory=False, sources=[src_p2],
            topic_ids=["t-quant"], relevance="current",
        ),
        Question(
            id="q-out", paper_id="paper-3", section_id="", label="4",
            text="Explain analog FM demodulator circuits.", marks=20,
            kind="theory", sources=[src_p2], topic_ids=[], relevance="outside",
        ),
    ]
    return AnalysisResult(
        syllabus_document_id="syl",
        syllabus_title="Signals Syllabus",
        page_evidence=[
            PageStatus(document_id="syl", page=1, method="embedded", uncertain=False, visual=False),
            PageStatus(document_id="lec", page=1, method="embedded", uncertain=False, visual=False),
            PageStatus(document_id="p1", page=1, method="embedded", uncertain=False, visual=False),
            PageStatus(document_id="p2", page=1, method="embedded", uncertain=False, visual=False),
        ],
        topics=topics,
        prerequisites=[],
        topic_assessments=assessments,
        outside_material=[],
        papers=[p1, p2, p3],
        questions=questions,
        families=[],
        history=ExamHistory(frequency_papers=2, marks_papers=2, required_papers=2, structures=[
            ObservedStructure(description="Section A · answer all 1; Section B · answer 1 of 2", paper_ids=["paper-1", "paper-2"], sources=[src_p1]),
        ]),
        notices=[],
        scoring=ScoringPolicy(),
    )


def test_official_vs_inferred_vs_conflicting_blueprints():
    analysis = _analysis_fixture()
    # 1. Official instructions inside syllabus take precedence
    official_pages = [PageEvidence(
        number=1,
        text="Total Marks: 25\nDuration: 90 minutes\nAnswer all questions.\n1. Sampling [10]\n2. Quantization [15]\n",
        method="embedded",
    )]
    official = build_blueprint(analysis, "run-1", official_pages)
    assert official.source_kind == "official"
    assert official.origin_kind == "official"
    assert official.confirmed
    assert official.total_marks == 25 and official.duration_minutes == 90

    # 2. Historically inferred from 2 consistent sittings
    inferred = build_blueprint(analysis, "run-1", [])
    assert inferred.source_kind == "historically_inferred"
    assert inferred.confirmed
    assert len(inferred.sections) == 2
    assert inferred.sections[0].selection_mode == "all"
    assert inferred.sections[1].selection_mode == "choose" and inferred.sections[1].required_count == 1

    # 3. Conflicting sittings -> insufficient (never invents rules)
    conflict = analysis.model_copy(deep=True)
    conflict.papers[1].total_marks = 40
    conflict.papers[1].sections[1].rule = SelectionRule(mode="all", source=conflict.papers[1].sections[1].source)
    insufficient = build_blueprint(conflict, "run-1", [])
    assert insufficient.source_kind == "insufficient"
    assert not insufficient.confirmed
    assert insufficient.sections == []

    # 4. Student adjustment rejects incompatible marks and accepts valid edits
    with pytest.raises(ValueError, match="unequal marks"):
        validate_and_apply_adjustment(insufficient, BlueprintAdjustmentRequest(
            analysis_id="run-1", duration_minutes=90, total_marks=20,
            sections=[BlueprintSection(
                id="s1", title="Sec", selection_mode="choose", question_count=2, required_count=1,
                slots=[BlueprintSlot(label="1", marks=10), BlueprintSlot(label="2", marks=15)],
            )],
        ))
    adjusted = validate_and_apply_adjustment(insufficient, BlueprintAdjustmentRequest(
        analysis_id="run-1", duration_minutes=90, total_marks=30,
        sections=[BlueprintSection(
            id="s1", title="Section A", selection_mode="choose", question_count=2, required_count=1,
            compulsory_labels=["1"],
            slots=[BlueprintSlot(label="1", marks=30, compulsory=True), BlueprintSlot(label="2", marks=30)],
        )],
    ))
    assert adjusted.source_kind == "adjusted" and adjusted.confirmed


def test_validator_catches_duplicates_out_of_syllabus_incomplete_math_and_diagrams():
    analysis = _analysis_fixture()
    bp = build_blueprint(analysis, "run-1", [])
    valid_src = Source(document_id="p1", page=1)
    bad_sections = [
        ExamSectionSpec(
            id="sec-1", title="Section A", selection_mode="all", required_count=1, compulsory_labels=["1"], required_marks=10,
            questions=[ExamQuestion(
                id="eq1", section_id="sec-1", label="1",
                text="Calculate sampling interval for (x + 2 [illegible]",
                marks=10, compulsory=True, origin="ai_generated", origin_label="AI",
                topic_ids=[], sources=[Source(document_id="missing-doc", page=9)],
                subparts=[ExamSubpart(id="s1", label="1.a", text="X", marks=4)],
            )],
        ),
        ExamSectionSpec(
            id="sec-2", title="Section B", selection_mode="choose", required_count=1, required_marks=20,
            questions=[
                ExamQuestion(
                    id="eq2", section_id="sec-2", label="2",
                    text="See Figure 1 and derive quantization variance.",
                    marks=20, origin="historical", origin_label="Past",
                    topic_ids=["t-quant"], sources=[valid_src], visual_sources=[],
                ),
                ExamQuestion(
                    id="eq3", section_id="sec-2", label="3",
                    text="Solve signal-to-quantization-noise ratio for b = 8 bits.",
                    marks=15, origin="ai_generated", origin_label="AI",
                    topic_ids=["t-quant"], sources=[valid_src],
                ),
            ],
        ),
    ]
    report = validate_exam(bad_sections, bp, analysis)
    assert not report.valid
    joined = " ".join(report.errors)
    assert "Subpart marks" in joined
    assert "different totals" in joined
    assert "current syllabus" in joined
    assert "reproduces an existing historical question" in joined
    assert "incomplete or unbalanced" in joined
    assert "figure or table" in joined
    assert "invalid document/page" in joined


def test_historical_mock_and_insufficient_bank_fallback():
    analysis = _analysis_fixture()
    bp = build_blueprint(analysis, "run-1", [])
    mock = generate_historical_mock(analysis, "run-1", bp, {"t-quant"}, NOW)
    assert mock.is_mock and not mock.contains_ai_questions and mock.validation.valid
    assert all(q.origin == "historical" for s in mock.sections for q in s.questions)
    assert all("q-out" != q.source_question_id for s in mock.sections for q in s.questions)

    # Insufficient question bank falls back cleanly without silently publishing invalid mock
    tight_bp = validate_and_apply_adjustment(bp, BlueprintAdjustmentRequest(
        analysis_id="run-1", duration_minutes=180, total_marks=100,
        sections=[BlueprintSection(
            id="sec-big", title="Section Big", selection_mode="all", question_count=5, required_count=5,
            marks_per_question=20,
        )],
    ))
    fallback = generate_historical_mock(analysis, "run-1", tight_bp, set(), NOW, allow_practice_fallback=True)
    assert not fallback.is_mock
    assert fallback.mode == "practice_fallback"
    assert fallback.fallback_for_mode == "historical_mock"
    assert fallback.limitation_reason
    with pytest.raises(ValueError):
        generate_historical_mock(analysis, "run-1", tight_bp, set(), NOW, allow_practice_fallback=False)


def test_ai_mock_provider_validation_and_failure_fallback(tmp_path):
    analysis = _analysis_fixture()
    bp = build_blueprint(analysis, "run-1", [])
    lib = CourseLibrary(tmp_path / "sim.db", tmp_path / "files")
    lib.initialize()
    store = ExamStore(lib)
    store.initialize()

    # Provider failure -> clean fallback, never silently publishes broken AI mock
    class FailingProvider:
        key = "failing"
        def complete(self, prompt, schema, pdf_page):
            raise ProviderFailure(quota=True)

    fallback = generate_ai_mock(
        analysis, "run-1", bp, set(), ModelAssistant(store, FailingProvider(), lambda: None), NOW
    )
    assert fallback.mode == "practice_fallback" and fallback.fallback_for_mode == "ai_mock"

    # Valid AI generation + semantic validation check
    class ValidAiProvider:
        key = "synthetic-ai-mock"
        def complete(self, prompt, schema, pdf_page):
            if "blueprint_slots" in prompt:
                return json.dumps({"items": [
                    {
                        "section_id": "sec-1", "slot_label": "1",
                        "text": "Prove the sampling reconstruction bound for bandlimited signal with cutoff 25 Hz.",
                        "marks": 10, "kind": "derivation", "modality": "mixed",
                        "topic_ids": ["t-samp"], "source_ids": [0], "subparts": [],
                    },
                    {
                        "section_id": "sec-2", "slot_label": "2",
                        "text": "Determine the minimum bit depth required to maintain 48 dB quantization SNR.",
                        "marks": 20, "kind": "numerical", "modality": "numerical",
                        "topic_ids": ["t-quant"], "source_ids": [0], "subparts": [],
                    },
                    {
                        "section_id": "sec-2", "slot_label": "3",
                        "text": "Contrast rectangular and Hamming spectral windows for finite signal truncation.",
                        "marks": 20, "kind": "comparison", "modality": "theory",
                        "topic_ids": ["t-spec"], "source_ids": [0], "subparts": [],
                    },
                ]})
            data = json.loads(prompt.split("Evidence (JSON):\n", 1)[1])
            return json.dumps({"items": [
                {"question_id": q["question_id"], "relevant_to_topic": True, "answerable": True, "reason": "Grounded."}
                for q in data["questions"]
            ]})

    ai_mock = generate_ai_mock(
        analysis, "run-1", bp, {"t-quant"}, ModelAssistant(store, ValidAiProvider(), lambda: None), NOW
    )
    assert ai_mock.is_mock and ai_mock.contains_ai_questions and ai_mock.validation.valid
    assert ai_mock.validation.semantic_checked and "not automatically proved" in (ai_mock.validation.semantic_advisory or "")
    assert "NOT predictions" in ai_mock.disclaimer
    assert all(q.origin == "ai_generated" for s in ai_mock.sections for q in s.questions)
