"""Study mode strategies, Gemini/Offline adapters, and output grounding validator."""

from abc import ABC, abstractmethod
from collections.abc import Sequence
import os
import re

from pydantic import BaseModel

from app.models import CrossReference, PhaseContent, PhaseDraft, SlideContent


class StudyModeStrategy(ABC):
    """Strategy governing pacing concentration and study depth emphasis per mode."""

    mode: str
    concentration_power: float
    questions_per_phase: int
    defer_skim_below: float
    focus_instruction: str


class QuickCramStrategy(StudyModeStrategy):
    mode = "quick_cram"
    concentration_power = 2.0
    questions_per_phase = 1
    defer_skim_below = 0.28
    focus_instruction = "Prioritize core definitions, formulas, and high-yield exam takeaways."


class CtPrepStrategy(StudyModeStrategy):
    mode = "ct_prep"
    concentration_power = 1.0
    questions_per_phase = 2
    defer_skim_below = 0.0
    focus_instruction = "Balance conceptual intuition, pseudocode traces, and likely class-test problems."


class DeepMasteryStrategy(StudyModeStrategy):
    mode = "deep_mastery"
    concentration_power = 0.6
    questions_per_phase = 3
    defer_skim_below = 0.0
    focus_instruction = "Cover full derivations, edge cases, complexity trade-offs, and prerequisites."


def get_study_mode_strategy(mode: str) -> StudyModeStrategy:
    """Resolve StudyModeStrategy by name."""
    key = mode.strip().lower()
    if key == "quick_cram":
        return QuickCramStrategy()
    if key == "ct_prep":
        return CtPrepStrategy()
    if key == "deep_mastery":
        return DeepMasteryStrategy()
    raise ValueError(f"Unsupported study mode '{mode}'. Use quick_cram, ct_prep, or deep_mastery.")


class _GeminiPhaseSchema(BaseModel):
    phase_title: str
    concepts_to_study: list[str]
    what_to_focus: str
    what_to_skim: str
    self_check_questions: list[str]


class StudySynthesizerAdapter(ABC):
    """Adapter interface for generating structured study content for a phase."""

    @abstractmethod
    def synthesize_phase(
        self,
        draft: PhaseDraft,
        slides: Sequence[SlideContent],
        mode_strategy: StudyModeStrategy,
        cross_refs: Sequence[CrossReference],
    ) -> PhaseContent:
        """Produce structured study content grounded in the phase's slides."""


def _collect_concepts(slides: Sequence[SlideContent], limit: int = 5) -> tuple[str, ...]:
    seen: set[str] = set()
    concepts: list[str] = []
    for slide in slides:
        for term in slide.key_terms:
            low = term.lower()
            if low not in seen:
                seen.add(low)
                concepts.append(term)
                if len(concepts) >= limit:
                    return tuple(concepts)
    if not concepts and slides:
        concepts.append(slides[0].title)
    return tuple(concepts)


def _extract_highlight_lines(slides: Sequence[SlideContent]) -> list[str]:
    lines: list[str] = []
    for slide in slides:
        for line in slide.raw_text.splitlines()[1:]:
            cleaned = line.strip(" -*\t")
            if len(cleaned) >= 12 and not cleaned.startswith("```"):
                lines.append(cleaned)
    return lines


class GroundedLocalSynthesizerAdapter(StudySynthesizerAdapter):
    """Deterministic offline synthesizer extracting concepts, focus cues, and questions from slides."""

    def synthesize_phase(
        self,
        draft: PhaseDraft,
        slides: Sequence[SlideContent],
        mode_strategy: StudyModeStrategy,
        cross_refs: Sequence[CrossReference],
    ) -> PhaseContent:
        if not slides:
            return PhaseContent(
                phase_title=f"Phase {draft.phase_index}",
                concepts_to_study=("Core Topic",),
                what_to_focus=mode_strategy.focus_instruction,
                what_to_skim="Skim repetitive setup bullets.",
                self_check_questions=(),
            )

        lead_title = slides[0].title
        end_title = slides[-1].title
        phase_title = (
            f"Phase {draft.phase_index}: {lead_title}"
            if len(slides) == 1 or lead_title == end_title
            else f"Phase {draft.phase_index}: {lead_title} -> {end_title}"
        )
        concepts = _collect_concepts(slides)
        highlights = _extract_highlight_lines(slides)

        formula_or_code = [
            line for line in highlights if re.search(r"[=<>()]|O\(|def ", line)
        ]
        focus_points = formula_or_code[:2] if formula_or_code else highlights[:2]
        focus_detail = " | ".join(focus_points) if focus_points else f"Master {', '.join(concepts[:3])}."
        what_to_focus = f"{mode_strategy.focus_instruction} Key anchors: {focus_detail}"

        light_slides = [s.title for s in slides if s.formula_token_count == 0 and s.code_line_count == 0]
        if light_slides:
            what_to_skim = f"Skim narrative motivation on: {', '.join(light_slides[:2])}."
        else:
            what_to_skim = "No filler slides here; review every equation and code step carefully."

        questions: list[str] = []
        for idx in range(mode_strategy.questions_per_phase):
            concept = concepts[idx % len(concepts)]
            slide = slides[idx % len(slides)]
            if idx == 0:
                questions.append(
                    f"Explain '{concept}' as presented on Slide {slide.slide_no} ({slide.title}) in your own words."
                )
            elif idx == 1:
                questions.append(
                    f"Trace or derive the main rule/complexity for '{concept}' on Slide {slide.slide_no}."
                )
            else:
                questions.append(
                    f"What happens to edge cases or assumptions when applying '{concept}' from Slide {slide.slide_no}?"
                )

        return PhaseContent(
            phase_title=phase_title,
            concepts_to_study=concepts,
            what_to_focus=what_to_focus,
            what_to_skim=what_to_skim,
            self_check_questions=tuple(questions),
        )


class GeminiStudySynthesizerAdapter(StudySynthesizerAdapter):
    """Uses Google GenAI (google-genai) with Pydantic structured output when GEMINI_API_KEY is set."""

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self._api_key = api_key or os.getenv("GEMINI_API_KEY")
        self._model = model or os.getenv("GEMINI_MODEL") or "gemini-2.5-flash"

    def synthesize_phase(
        self,
        draft: PhaseDraft,
        slides: Sequence[SlideContent],
        mode_strategy: StudyModeStrategy,
        cross_refs: Sequence[CrossReference],
    ) -> PhaseContent:
        if not self._api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured.")

        from google import genai
        from google.genai import types

        client = genai.Client(api_key=self._api_key)
        slide_dump = "\n\n".join(f"[Slide {s.slide_no}: {s.title}]\n{s.raw_text}" for s in slides)
        ref_dump = "\n".join(r.note for r in cross_refs) or "None"
        prompt = (
            f"Study Mode: {mode_strategy.mode} ({mode_strategy.focus_instruction})\n"
            f"Allocated Minutes: {draft.allocated_minutes}\n"
            f"Exact Questions Needed: {mode_strategy.questions_per_phase}\n"
            f"Prerequisite Links:\n{ref_dump}\n\n"
            f"Grounded Slide Content:\n{slide_dump}"
        )
        response = client.models.generate_content(
            model=self._model,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=_GeminiPhaseSchema,
                temperature=0.2,
            ),
        )
        parsed: _GeminiPhaseSchema = response.parsed
        return PhaseContent(
            phase_title=parsed.phase_title,
            concepts_to_study=tuple(parsed.concepts_to_study),
            what_to_focus=parsed.what_to_focus,
            what_to_skim=parsed.what_to_skim,
            self_check_questions=tuple(parsed.self_check_questions),
        )


class MockStudySynthesizerAdapter(StudySynthesizerAdapter):
    """Deterministic test double for isolated service and API testing."""

    def synthesize_phase(
        self,
        draft: PhaseDraft,
        slides: Sequence[SlideContent],
        mode_strategy: StudyModeStrategy,
        cross_refs: Sequence[CrossReference],
    ) -> PhaseContent:
        concepts = _collect_concepts(slides)
        questions = tuple(
            f"[Mock Check {i + 1}] Summarize {concepts[i % len(concepts)]}."
            for i in range(mode_strategy.questions_per_phase)
        )
        return PhaseContent(
            phase_title=f"Phase {draft.phase_index}: {slides[0].title if slides else 'Study'}",
            concepts_to_study=concepts,
            what_to_focus=f"Focus on {', '.join(concepts[:3])} ({mode_strategy.mode}).",
            what_to_skim="Skim non-essential transition bullets.",
            self_check_questions=questions,
        )


def validate_phase_content(
    content: PhaseContent,
    draft: PhaseDraft,
    mode_strategy: StudyModeStrategy,
    slides: Sequence[SlideContent],
) -> PhaseContent:
    """Deterministically validate and repair generated PhaseContent without altering budget."""
    fallback = GroundedLocalSynthesizerAdapter().synthesize_phase(
        draft, slides, mode_strategy, draft.cross_refs
    )

    title = content.phase_title.strip() or fallback.phase_title
    concepts = tuple(c.strip() for c in content.concepts_to_study if c.strip()) or fallback.concepts_to_study
    focus = content.what_to_focus.strip() or fallback.what_to_focus
    skim = content.what_to_skim.strip() or fallback.what_to_skim

    cleaned_qs = [q.strip() for q in content.self_check_questions if q.strip()]
    target_q = mode_strategy.questions_per_phase
    if len(cleaned_qs) < target_q:
        for fq in fallback.self_check_questions:
            if fq not in cleaned_qs:
                cleaned_qs.append(fq)
            if len(cleaned_qs) >= target_q:
                break
    questions = tuple(cleaned_qs[:target_q])

    return PhaseContent(
        phase_title=title,
        concepts_to_study=concepts,
        what_to_focus=focus,
        what_to_skim=skim,
        self_check_questions=questions,
    )


class StudyGenerationService:
    """Coordinates StudySynthesizerAdapter with deterministic fallback and validation."""

    def __init__(
        self,
        primary_adapter: StudySynthesizerAdapter | None = None,
        fallback_adapter: StudySynthesizerAdapter | None = None,
    ) -> None:
        self._fallback = fallback_adapter or GroundedLocalSynthesizerAdapter()
        self._primary = primary_adapter or self._fallback

    def build_phase_content(
        self,
        draft: PhaseDraft,
        slides: Sequence[SlideContent],
        mode_strategy: StudyModeStrategy,
    ) -> PhaseContent:
        try:
            raw = self._primary.synthesize_phase(draft, slides, mode_strategy, draft.cross_refs)
        except Exception:
            raw = self._fallback.synthesize_phase(draft, slides, mode_strategy, draft.cross_refs)
        return validate_phase_content(raw, draft, mode_strategy, slides)
