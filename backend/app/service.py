"""Application service orchestrating SlidePilot's 5 domain modules."""

from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
import os
import uuid

from app.generation.synthesizer import (
    GeminiStudySynthesizerAdapter,
    GroundedLocalSynthesizerAdapter,
    StudyGenerationService,
    StudySynthesizerAdapter,
    get_study_mode_strategy,
)
from app.ingestion.adapters import get_slide_adapter
from app.models import ActivityEvent, ParsedDeck, StudyPhase, StudyPlan
from app.reporting.exporters import PlanExporterFactory
from app.retrieval.rag import get_retrieval_strategy
from app.rules.engine import analyze_slides, pack_phases
from app.workspace.observers import (
    PlanProgressObserver,
    ProgressSubject,
    StudyLogObserver,
)
from app.workspace.repository import StudyRepository

_FIXTURES_DIR = Path(__file__).resolve().parent.parent / "fixtures"
_SAMPLES = {
    "adversarial_search_demo": (
        "adversarial_search_demo.md",
        "adversarial_search_syllabus.txt",
    ),
}


def compute_progress_metrics(plan: StudyPlan) -> dict:
    """Compute summary completion metrics for a StudyPlan."""
    total = len(plan.phases)
    completed = sum(1 for p in plan.phases if p.completed)
    remaining = sum(p.allocated_minutes for p in plan.phases if not p.completed)
    low_conf = [
        p.id
        for p in plan.phases
        if p.confidence_rating is not None and p.confidence_rating <= 2
    ]
    pct = round((completed / total) * 100.0, 1) if total else 0.0
    return {
        "completed_phases": completed,
        "total_phases": total,
        "completion_pct": pct,
        "remaining_minutes": remaining,
        "low_confidence_phase_ids": low_conf,
    }


class SlidePilotService:
    """Coordinates ingestion, RAG, deterministic rules, synthesis, persistence, and exports."""

    def __init__(
        self,
        repository: StudyRepository,
        synthesizer_adapter: StudySynthesizerAdapter | None = None,
    ) -> None:
        self._repo = repository
        if synthesizer_adapter is not None:
            self._synthesizer = synthesizer_adapter
            self.synthesizer_mode = type(synthesizer_adapter).__name__
        elif os.getenv("GEMINI_API_KEY"):
            self._synthesizer = GeminiStudySynthesizerAdapter()
            self.synthesizer_mode = "gemini"
        else:
            self._synthesizer = GroundedLocalSynthesizerAdapter()
            self.synthesizer_mode = "offline_grounded"

        self._generation = StudyGenerationService(
            primary_adapter=self._synthesizer,
            fallback_adapter=GroundedLocalSynthesizerAdapter(),
        )
        self._subject = ProgressSubject()
        self.progress_observer = PlanProgressObserver()
        self._subject.attach(self.progress_observer)
        self._subject.attach(StudyLogObserver(self._repo))

    def _now_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def load_sample(self, sample_id: str) -> tuple[bytes, str, str]:
        if sample_id not in _SAMPLES:
            raise ValueError(f"Unknown sample_id '{sample_id}'.")
        deck_file, syllabus_file = _SAMPLES[sample_id]
        deck_bytes = (_FIXTURES_DIR / deck_file).read_bytes()
        syllabus_path = _FIXTURES_DIR / syllabus_file
        syllabus_text = syllabus_path.read_text(encoding="utf-8") if syllabus_path.exists() else ""
        return deck_bytes, deck_file, syllabus_text

    def generate_plan(
        self,
        raw_bytes: bytes,
        filename: str,
        syllabus_text: str = "",
        available_minutes: int = 60,
        study_mode: str = "ct_prep",
        retrieval_strategy: str = "bm25",
    ) -> StudyPlan:
        adapter = get_slide_adapter(filename)
        deck = adapter.parse(raw_bytes, filename)
        return self.generate_from_deck(
            deck=deck,
            syllabus_text=syllabus_text,
            available_minutes=available_minutes,
            study_mode=study_mode,
            retrieval_strategy=retrieval_strategy,
        )

    def generate_from_deck(
        self,
        deck: ParsedDeck,
        syllabus_text: str = "",
        available_minutes: int = 60,
        study_mode: str = "ct_prep",
        retrieval_strategy: str = "bm25",
    ) -> StudyPlan:
        """Generate an ordinary CT plan from an already extracted deck."""
        plan_id = str(uuid.uuid4())
        plan = self._build_plan(
            plan_id=plan_id,
            deck=deck,
            syllabus_text=syllabus_text,
            available_minutes=available_minutes,
            study_mode=study_mode,
            retrieval_strategy=retrieval_strategy,
            created_at=self._now_iso(),
        )
        self._repo.save_plan(plan)
        self._repo.save_activity(
            ActivityEvent(
                id=str(uuid.uuid4()),
                plan_id=plan.id,
                event_type="plan_generated",
                message=f"Generated '{plan.title}' ({len(plan.phases)} phases, {plan.total_allocated_minutes} min, mode={plan.study_mode})",
                recorded_at=self._now_iso(),
            )
        )
        return plan

    def _build_plan(
        self,
        plan_id: str,
        deck: ParsedDeck,
        syllabus_text: str,
        available_minutes: int,
        study_mode: str,
        retrieval_strategy: str,
        created_at: str,
        reuse_phases: tuple[StudyPhase, ...] = (),
        reuse_only_same_mode: bool = False,
    ) -> StudyPlan:
        retrieval = get_retrieval_strategy(retrieval_strategy)
        mode_strategy = get_study_mode_strategy(study_mode)

        syllabus_scores = retrieval.score_syllabus_relevance(deck.slides, syllabus_text)
        analyses = analyze_slides(deck, syllabus_scores)
        updated_analyses, drafts = pack_phases(
            deck=deck,
            analyses=analyses,
            retrieval=retrieval,
            available_minutes=available_minutes,
            concentration_power=mode_strategy.concentration_power,
            defer_skim_below=mode_strategy.defer_skim_below,
        )

        slide_map = {s.slide_no: s for s in deck.slides}
        existing_by_slides = {p.slide_numbers: p for p in reuse_phases} if reuse_only_same_mode else {}

        phases: list[StudyPhase] = []
        for draft in drafts:
            phase_slides = tuple(slide_map[n] for n in draft.slide_numbers)
            if draft.slide_numbers in existing_by_slides:
                prev = existing_by_slides[draft.slide_numbers]
                phases.append(
                    replace(
                        prev,
                        id=f"{plan_id}-p{draft.phase_index}",
                        phase_index=draft.phase_index,
                        allocated_minutes=draft.allocated_minutes,
                        primary_depth=draft.primary_depth,
                        cross_refs=draft.cross_refs,
                    )
                )
            else:
                content = self._generation.build_phase_content(draft, phase_slides, mode_strategy)
                phases.append(
                    StudyPhase(
                        id=f"{plan_id}-p{draft.phase_index}",
                        phase_index=draft.phase_index,
                        phase_title=content.phase_title,
                        slide_numbers=draft.slide_numbers,
                        allocated_minutes=draft.allocated_minutes,
                        primary_depth=draft.primary_depth,
                        concepts_to_study=content.concepts_to_study,
                        what_to_focus=content.what_to_focus,
                        what_to_skim=content.what_to_skim,
                        cross_refs=draft.cross_refs,
                        self_check_questions=content.self_check_questions,
                    )
                )

        return StudyPlan(
            id=plan_id,
            title=deck.title,
            source_format=deck.source_format,
            study_mode=mode_strategy.mode,
            retrieval_strategy=retrieval.name,
            available_minutes=available_minutes,
            total_allocated_minutes=sum(p.allocated_minutes for p in phases),
            created_at=created_at,
            deck=deck,
            syllabus_text=syllabus_text,
            slide_analyses=updated_analyses,
            phases=tuple(phases),
        )

    def list_plans(self) -> list[StudyPlan]:
        return self._repo.list_plans()

    def get_plan(self, plan_id: str) -> StudyPlan | None:
        return self._repo.get_plan(plan_id)

    def delete_plan(self, plan_id: str) -> bool:
        return self._repo.delete_plan(plan_id)

    def rebudget_plan(
        self,
        plan_id: str,
        available_minutes: int,
        study_mode: str,
        retrieval_strategy: str | None = None,
    ) -> StudyPlan | None:
        existing = self._repo.get_plan(plan_id)
        if existing is None:
            return None

        target_retrieval = retrieval_strategy or existing.retrieval_strategy
        same_mode = (
            study_mode.strip().lower() == existing.study_mode
            and target_retrieval.strip().lower() == existing.retrieval_strategy
        )
        rebuilt = self._build_plan(
            plan_id=existing.id,
            deck=existing.deck,
            syllabus_text=existing.syllabus_text,
            available_minutes=available_minutes,
            study_mode=study_mode,
            retrieval_strategy=target_retrieval,
            created_at=existing.created_at,
            reuse_phases=existing.phases,
            reuse_only_same_mode=same_mode,
        )
        self._repo.save_plan(rebuilt)
        self._repo.save_activity(
            ActivityEvent(
                id=str(uuid.uuid4()),
                plan_id=rebuilt.id,
                event_type="plan_rebudgeted",
                message=f"Rebudgeted to {rebuilt.total_allocated_minutes}/{available_minutes} min (mode={rebuilt.study_mode})",
                recorded_at=self._now_iso(),
            )
        )
        return rebuilt

    def update_phase_progress(
        self,
        plan_id: str,
        phase_id: str,
        completed: bool | None = None,
        confidence_rating: int | None = None,
    ) -> StudyPlan | None:
        updated = self._repo.update_phase(
            plan_id=plan_id,
            phase_id=phase_id,
            completed=completed,
            confidence_rating=confidence_rating,
        )
        if updated is None:
            return None
        self._subject.notify(updated, phase_id)
        return updated

    def export_plan(self, plan_id: str, fmt: str) -> tuple[str, str, str] | None:
        plan = self._repo.get_plan(plan_id)
        if plan is None:
            return None
        exporter = PlanExporterFactory.create(fmt)
        return exporter.export(plan), exporter.content_type, exporter.file_extension

    def list_activity(self, plan_id: str | None = None) -> list[ActivityEvent]:
        return self._repo.list_activity(plan_id)
