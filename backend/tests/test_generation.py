"""TDD tests for Module 4: StudyModeStrategy, Synthesizer Adapters, and Validator."""

from app.generation.synthesizer import (
    GroundedLocalSynthesizerAdapter,
    MockStudySynthesizerAdapter,
    StudyGenerationService,
    StudySynthesizerAdapter,
    get_study_mode_strategy,
    validate_phase_content,
)
from app.ingestion.adapters import extract_slide_features
from app.models import CrossReference, PhaseContent, PhaseDraft


class _BrokenLiveAdapter(StudySynthesizerAdapter):
    """Simulates a failing Gemini/network call to test offline fallback."""

    def synthesize_phase(self, draft, slides, mode_strategy, cross_refs):
        raise RuntimeError("API timeout")


def test_study_mode_strategies_differentiate_questions_and_concentration() -> None:
    cram = get_study_mode_strategy("quick_cram")
    ct = get_study_mode_strategy("ct_prep")
    deep = get_study_mode_strategy("deep_mastery")

    assert cram.questions_per_phase == 1
    assert ct.questions_per_phase == 2
    assert deep.questions_per_phase == 3
    assert cram.concentration_power > ct.concentration_power > deep.concentration_power


def test_grounded_local_synthesizer_produces_valid_concepts_and_questions() -> None:
    slides = (
        extract_slide_features(
            6,
            "Minimax Value Definition",
            "Optimal utility propagation MINIMAX(s) = max_a min_b U(s).\n- Complete for finite trees.",
        ),
        extract_slide_features(
            7,
            "Minimax Pseudocode",
            "```python\ndef max_value(s):\n    return v\n```\nTime complexity O(b^m).",
        ),
    )
    draft = PhaseDraft(
        phase_index=1,
        slide_numbers=(6, 7),
        allocated_minutes=14,
        primary_depth="deep_dive",
        cross_refs=(
            CrossReference(
                from_slide_no=4,
                to_slide_no=6,
                shared_terms=("utility",),
                score=0.5,
                note="Review Formal Game Definition on Slide 4.",
            ),
        ),
    )
    mode = get_study_mode_strategy("ct_prep")
    content = GroundedLocalSynthesizerAdapter().synthesize_phase(draft, slides, mode, draft.cross_refs)

    assert len(content.concepts_to_study) >= 2
    assert content.what_to_focus
    assert len(content.self_check_questions) == 2


def test_validator_repairs_empty_fields_and_question_count_without_touching_budget() -> None:
    slides = (
        extract_slide_features(3, "Games Overview", "Zero-sum utility U1(s) + U2(s) = 0."),
    )
    draft = PhaseDraft(
        phase_index=1,
        slide_numbers=(3,),
        allocated_minutes=8,
        primary_depth="core",
        cross_refs=(),
    )
    mode = get_study_mode_strategy("deep_mastery")
    malformed = PhaseContent(
        phase_title="",
        concepts_to_study=(),
        what_to_focus="",
        what_to_skim="",
        self_check_questions=("Only one?",),
    )

    repaired = validate_phase_content(malformed, draft, mode, slides)
    assert repaired.phase_title
    assert len(repaired.concepts_to_study) >= 1
    assert repaired.what_to_focus
    assert repaired.what_to_skim
    assert len(repaired.self_check_questions) == 3
    assert draft.allocated_minutes == 8


def test_generation_service_falls_back_to_offline_when_primary_adapter_fails() -> None:
    slides = (
        extract_slide_features(6, "Minimax", "MINIMAX(s) propagates terminal utility values."),
    )
    draft = PhaseDraft(1, (6,), 10, "core", ())
    mode = get_study_mode_strategy("quick_cram")

    service = StudyGenerationService(
        primary_adapter=_BrokenLiveAdapter(),
        fallback_adapter=MockStudySynthesizerAdapter(),
    )
    result = service.build_phase_content(draft, slides, mode)
    assert len(result.self_check_questions) == 1
    assert result.concepts_to_study


def test_gemini_ct_adapter_keeps_default_and_accepts_model_override(monkeypatch) -> None:
    from types import SimpleNamespace

    from google import genai

    from app.generation.synthesizer import GeminiStudySynthesizerAdapter

    configured_models: list[str] = []

    def generate_content(*, model, contents, config):
        assert "[Slide 1: Sampling]" in contents
        assert config.response_mime_type == "application/json"
        configured_models.append(model)
        return SimpleNamespace(parsed=SimpleNamespace(
            phase_title="Sampling",
            concepts_to_study=["samples"],
            what_to_focus="Study the sample rate.",
            what_to_skim="Review the title briefly.",
            self_check_questions=["What is sampling?"],
        ))

    monkeypatch.setattr(genai, "Client", lambda **_: SimpleNamespace(
        models=SimpleNamespace(generate_content=generate_content),
    ))
    slide = extract_slide_features(1, "Sampling", "A series of samples has x = 1.")
    draft = PhaseDraft(1, (1,), 10, "core", ())
    mode = get_study_mode_strategy("ct_prep")

    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    adapter = GeminiStudySynthesizerAdapter(api_key="fake-key")
    assert adapter.synthesize_phase(draft, (slide,), mode, ()).phase_title == "Sampling"
    monkeypatch.setenv("GEMINI_MODEL", "configured-model")
    GeminiStudySynthesizerAdapter(api_key="fake-key").synthesize_phase(draft, (slide,), mode, ())
    GeminiStudySynthesizerAdapter(api_key="fake-key", model="explicit-model").synthesize_phase(
        draft, (slide,), mode, ()
    )
    assert configured_models == ["gemini-2.5-flash", "configured-model", "explicit-model"]
