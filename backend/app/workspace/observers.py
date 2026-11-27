"""Observer pattern implementation for tracking phase completion and activity logs."""

from abc import ABC, abstractmethod
from collections.abc import Callable
from datetime import datetime, timezone
import uuid

from app.models import ActivityEvent, StudyPlan
from app.workspace.repository import StudyRepository


class ProgressObserver(ABC):
    """Observer notified whenever a student updates progress on a study phase."""

    @abstractmethod
    def on_phase_updated(self, plan: StudyPlan, updated_phase_id: str) -> None:
        """React to a phase completion or confidence rating change."""


class PlanProgressObserver(ProgressObserver):
    """Computes live completion percentage, remaining minutes, and weak-confidence phases."""

    def __init__(self) -> None:
        self.latest_summary: dict[str, dict] = {}

    def on_phase_updated(self, plan: StudyPlan, updated_phase_id: str) -> None:
        total_phases = len(plan.phases)
        completed_phases = sum(1 for p in plan.phases if p.completed)
        remaining_minutes = sum(p.allocated_minutes for p in plan.phases if not p.completed)
        low_confidence = [
            p.id
            for p in plan.phases
            if p.confidence_rating is not None and p.confidence_rating <= 2
        ]
        pct = round((completed_phases / total_phases) * 100.0, 1) if total_phases else 0.0
        self.latest_summary[plan.id] = {
            "completed_phases": completed_phases,
            "total_phases": total_phases,
            "completion_pct": pct,
            "remaining_minutes": remaining_minutes,
            "low_confidence_phase_ids": low_confidence,
        }


class StudyLogObserver(ProgressObserver):
    """Persists timestamped study progress events via StudyRepository."""

    def __init__(
        self,
        repository: StudyRepository,
        now_fn: Callable[[], str] | None = None,
    ) -> None:
        self._repo = repository
        self._now_fn = now_fn or (lambda: datetime.now(timezone.utc).isoformat())

    def on_phase_updated(self, plan: StudyPlan, updated_phase_id: str) -> None:
        phase = next((p for p in plan.phases if p.id == updated_phase_id), None)
        if phase is None:
            return
        status = "completed" if phase.completed else "in_progress"
        conf_note = (
            f", confidence={phase.confidence_rating}/5"
            if phase.confidence_rating is not None
            else ""
        )
        event = ActivityEvent(
            id=str(uuid.uuid4()),
            plan_id=plan.id,
            event_type="phase_progress",
            message=f"{phase.phase_title} marked {status}{conf_note}",
            recorded_at=self._now_fn(),
        )
        self._repo.save_activity(event)


class ProgressSubject:
    """Subject dispatching phase progress updates to registered observers."""

    def __init__(self) -> None:
        self._observers: list[ProgressObserver] = []

    def attach(self, observer: ProgressObserver) -> None:
        self._observers.append(observer)

    def notify(self, plan: StudyPlan, updated_phase_id: str) -> None:
        for observer in self._observers:
            observer.on_phase_updated(plan, updated_phase_id)
