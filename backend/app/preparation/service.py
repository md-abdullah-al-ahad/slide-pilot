"""Course roadmap revisions, progress, and snapshot-only replanning."""

from collections import Counter
from collections.abc import Callable
from datetime import date, datetime, timezone
import json
import sqlite3
from uuid import uuid4
from zoneinfo import ZoneInfo

from app.final_exam.adapters import ModelAssistant, SemanticProvider, configured_provider
from app.final_exam.service import FinalExamService
from app.preparation.guidance import build_guidance, recommend_questions
from app.preparation.models import (
    AttemptInput, PreparationSettings, ProgressMetrics, QuestionAttempt, RoadmapRequest,
    RoadmapRevision, RoadmapSchedule, RoadmapView, ScheduledTask, TaskProgress, TaskUpdate, TopicProgress, TopicUpdate,
)
from app.preparation.scheduler import Progress, availability, build_schedule
from app.preparation.storage import RoadmapConflict, RoadmapStore
from app.simulation.storage import SimulationStore
from app.workspace.library import WorkspaceNotFound


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _tasks(revision: RoadmapRevision) -> list[ScheduledTask]:
    return [task for day in revision.schedule.days for task in day.tasks]


def _progress(
    preparation: dict[str, int], topics: list[TopicProgress], entries: list[TaskProgress], attempts: list[QuestionAttempt],
    simulation_weak_topics: set[str] | None = None,
) -> Progress:
    levels = dict(preparation)
    completed = set()
    weak = set(simulation_weak_topics or set())
    for topic in topics:
        if topic.completed:
            completed.add(topic.topic_id)
        if topic.confidence is None:
            levels.pop(topic.topic_id, None)
        else:
            levels[topic.topic_id] = topic.confidence
            if topic.confidence <= 2:
                weak.add(topic.topic_id)
    latest = {attempt.question_id: attempt for attempt in attempts if attempt.outcome != "reviewed"}
    weak_questions = {key for key, attempt in latest.items() if attempt.outcome in ("partial", "stuck")}
    weak.update(key for attempt_id in weak_questions for key in latest[attempt_id].topic_ids)
    spent, study, practice = Counter(), Counter(), Counter()
    for entry in entries:
        if entry.status != "completed":
            continue
        spent[entry.recorded_on] += entry.actual_minutes
        credited = study if entry.task.kind == "study" else practice if entry.task.kind == "practice" else None
        if credited is not None:
            for key in entry.task.topic_ids:
                credited[key] += entry.task.minutes
    return Progress(
        preparation=levels, completed=completed, credited_study=dict(study), credited_practice=dict(practice),
        spent=dict(spent), solved={key for key, attempt in latest.items() if attempt.outcome == "solved"},
        weak=weak, weak_questions=weak_questions, simulation_weak_topics=set(simulation_weak_topics or set()),
    )


def _changes(
    previous: RoadmapRevision | None, analysis_id: str, settings: PreparationSettings, fresh: RoadmapSchedule,
) -> list[str]:
    if previous is None:
        return ["Initial schedule generated from the selected examination analysis."]
    changes = []
    old = previous.settings
    if previous.analysis_id != analysis_id:
        changes.append("Switched to an updated examination analysis. Existing study and question progress was retained.")
    if settings.exam_date != old.exam_date:
        changes.append(f"Examination moved from {old.exam_date} to {settings.exam_date}.")
    calendar_fields = ("start_date", "daily_minutes", "weekday_minutes", "date_minutes", "unavailable_dates",
                       "session_minutes", "daily_start", "timezone")
    if any(getattr(old, key) != getattr(settings, key) for key in calendar_fields):
        changes.append("Study availability or session settings changed.")
    if fresh.as_of != previous.schedule.as_of:
        changes.append(f"Rescheduled outstanding work from {fresh.as_of}.")
    if not changes:
        changes.append("Replanned outstanding work using the latest preparation and practice progress.")
    changes.append(f"Scheduled workload changed from {previous.schedule.scheduled_minutes} to {fresh.scheduled_minutes} minutes.")
    return changes


class RoadmapService:
    def __init__(
        self, exams: FinalExamService, *,
        provider: Callable[[], SemanticProvider | None] = configured_provider,
        clock: Callable[[], datetime] = _now,
    ) -> None:
        self.exams = exams
        self.store = RoadmapStore(exams.library)
        self.simulations = SimulationStore(exams.library)
        self.provider = provider
        self.clock = clock

    def _simulation_weakness(self, conn: sqlite3.Connection, course_id: str) -> set[str]:
        weak: set[str] = set()
        try:
            rows = conn.execute(
                "SELECT payload FROM simulation_sessions WHERE owner_id = ? AND course_id = ?",
                (self.store.library.owner_id, course_id),
            ).fetchall()
        except sqlite3.OperationalError:
            return weak
        for row in rows:
            review = json.loads(row["payload"]).get("review")
            if review:
                weak.update(review.get("weak_topic_ids") or ())
        return weak

    @staticmethod
    def _active(previous: RoadmapRevision | None, expected: str | None) -> None:
        if (previous.id if previous else None) != expected:
            raise RoadmapConflict("A newer roadmap exists. Reload it before making changes.")

    def _today(self, settings: PreparationSettings) -> date:
        return self.clock().astimezone(ZoneInfo(settings.timezone)).date()

    def generate(self, course_id: str, request: RoadmapRequest) -> RoadmapView:
        # Reading the published result does not invoke the extraction or analysis pipeline.
        analysis = self.exams.result(course_id, request.analysis_id)
        current_topics = {topic.id: topic for topic in analysis.topics}
        if not current_topics:
            raise ValueError("The selected analysis has no confirmed syllabus topics. Review its syllabus first.")
        if not (set(request.preparation) | set(request.completed_topics)) <= current_topics.keys():
            raise ValueError("Preparation levels and completed topics must refer to the selected syllabus.")
        with self.store.connect() as conn:
            previous = self.store.latest(conn, course_id)
            self._active(previous, request.previous_revision_id)
            reuse = self.store.latest(conn, course_id, request.analysis_id)
        settings = request.settings
        today = self._today(settings)
        if previous is None and settings.exam_date < today:
            raise ValueError("Choose an examination date on or after today.")
        if settings.start_date is None:
            settings = settings.model_copy(update={"start_date": min(today, settings.exam_date)})
        if (settings.exam_date - settings.start_date).days > 366:
            raise ValueError("The current preparation window is limited to 366 days.")
        questions = recommend_questions(analysis)
        if reuse:
            guidance = {topic.id: topic.guidance for topic in reuse.schedule.topics}
            guidance_warnings = [message for message in reuse.schedule.warnings if message.startswith("Optional model guidance")]
        else:
            assistant = None
            if request.use_model:
                model_provider = self.provider()
                if model_provider:
                    assistant = ModelAssistant(self.exams.store, model_provider, lambda: None)
            guidance, guidance_warnings = build_guidance(analysis, questions, assistant)
            if request.use_model and not assistant:
                guidance_warnings.append("Optional model guidance is not configured. The roadmap uses saved syllabus and exam evidence.")

        mock_duration = request.mock_duration_minutes
        if request.include_mock_exams > 0 and mock_duration is None:
            self.simulations.initialize()
            bp = self.simulations.latest_blueprint(course_id, request.analysis_id)
            if bp and bp.duration_minutes:
                mock_duration = bp.duration_minutes

        with self.store.connect(write=True) as conn:
            previous = self.store.latest(conn, course_id)
            self._active(previous, request.previous_revision_id)
            existing = {topic.topic_id: topic for topic in self.store.topics(conn, course_id)}
            updates = set(request.preparation) | set(request.completed_topics)
            for key in sorted(updates):
                old = existing.get(key)
                confidence = request.preparation.get(key, old.confidence if old else analysis.preparation.get(key))
                completed = key in request.completed_topics or bool(old and old.completed)
                self.store.save_topic(conn, course_id, TopicProgress(
                    topic_id=key, title=current_topics[key].title, completed=completed,
                    confidence=confidence, updated_at=self.clock(),
                ))
            entries = self.store.task_progress(conn, course_id)
            if previous:
                tracked = {row.task.id for row in entries if row.revision_id == previous.id}
                for old_task in _tasks(previous):
                    if old_task.date < today and old_task.id not in tracked:
                        row = TaskProgress(revision_id=previous.id, task=old_task, status="missed", actual_minutes=0,
                                           recorded_on=today, updated_at=self.clock())
                        self.store.save_task(conn, course_id, row)
                        entries.append(row)
            sim_weak = self._simulation_weakness(conn, course_id) if request.apply_simulation_outcomes else set()
            progress = _progress(analysis.preparation, self.store.topics(conn, course_id), entries,
                                 self.store.attempts(conn, course_id), sim_weak)
            schedule = build_schedule(
                analysis, settings, today, guidance, questions, progress, guidance_warnings,
                include_mock_exams=request.include_mock_exams,
                mock_duration_minutes=mock_duration,
                mock_review_minutes=request.include_mock_review_minutes,
            )
            if previous and previous.analysis_id == request.analysis_id and previous.settings == settings and previous.schedule == schedule:
                return self._view(conn, course_id, previous)
            change_summary = _changes(previous, request.analysis_id, settings, schedule)
            if request.include_mock_exams > 0:
                change_summary.append(f"Scheduled {request.include_mock_exams} timed mock examination(s) and post-exam review.")
            revision = RoadmapRevision(
                id=uuid4().hex, parent_id=previous.id if previous else None, analysis_id=request.analysis_id,
                number=previous.number + 1 if previous else 1, created_at=self.clock(),
                change_summary=change_summary,
                settings=settings, schedule=schedule,
            )
            self.store.insert(conn, course_id, revision)
            return self._view(conn, course_id, revision)

    def view(self, course_id: str, revision_id: str) -> RoadmapView:
        with self.store.connect() as conn:
            revision = self.store.revision(conn, course_id, revision_id)
            return self._view(conn, course_id, revision)

    def _view(self, conn: sqlite3.Connection, course_id: str, revision: RoadmapRevision) -> RoadmapView:
        topics = self.store.topics(conn, course_id)
        task_progress = self.store.task_progress(conn, course_id)
        attempts = self.store.attempts(conn, course_id)
        progress = _progress({}, topics, task_progress, attempts, self._simulation_weakness(conn, course_id))
        today = self._today(revision.settings)
        active = _tasks(revision)
        active_progress = {item.task.id: item for item in task_progress if item.revision_id == revision.id}
        active_done = sum(item.status == "completed" for item in active_progress.values())
        other_done = sum(item.status == "completed" and item.revision_id != revision.id for item in task_progress)
        missed = sum(item.status == "missed" for item in task_progress)
        missed += sum(task.date < today and task.id not in active_progress for task in active)
        remaining = sum(max(0, minutes - progress.spent.get(day, 0))
                        for day, minutes in availability(revision.settings, today).items())
        topic_ids = {item.id for item in revision.schedule.topics}
        metrics = ProgressMetrics(
            completed_tasks=active_done + other_done, total_tasks=len(active) + other_done,
            completed_topics=len(progress.completed & topic_ids), total_topics=len(topic_ids),
            attempted_questions=len({item.question_id for item in attempts if item.outcome != "reviewed"}),
            scheduled_questions=len({identifier for task in active for identifier in task.question_ids}),
            spent_minutes=sum(progress.spent.values()), remaining_minutes=remaining, missed_tasks=missed,
            weak_topic_ids=sorted(progress.weak & topic_ids),
            material_coverage=dict(Counter(item.coverage for item in revision.schedule.topics)),
        )
        return RoadmapView(revision=revision, today=today, topics=topics, task_progress=task_progress,
                           attempts=attempts, overview=metrics)

    def update_task(self, course_id: str, revision_id: str, task_id: str, data: TaskUpdate) -> RoadmapView:
        with self.store.connect(write=True) as conn:
            revision = self.store.revision(conn, course_id, revision_id)
            self._active(self.store.latest(conn, course_id), revision_id)
            task = next((item for item in _tasks(revision) if item.id == task_id), None)
            if not task:
                raise WorkspaceNotFound("Study task not found.")
            previous = next((item for item in self.store.task_progress(conn, course_id)
                             if item.revision_id == revision_id and item.task.id == task_id), None)
            if data.status == "pending":
                self.store.reset_task(conn, course_id, revision_id, task_id)
            else:
                actual = 0
                recorded = self._today(revision.settings)
                if data.status == "completed":
                    was_completed = previous is not None and previous.status == "completed"
                    actual = data.actual_minutes if data.actual_minutes is not None else (previous.actual_minutes if was_completed else task.minutes)
                    if was_completed:
                        recorded = previous.recorded_on
                self.store.save_task(conn, course_id, TaskProgress(
                    revision_id=revision_id, task=task, status=data.status, actual_minutes=actual,
                    recorded_on=recorded, updated_at=self.clock(),
                ))
            return self._view(conn, course_id, revision)

    def update_topic(self, course_id: str, revision_id: str, topic_id: str, data: TopicUpdate) -> RoadmapView:
        with self.store.connect(write=True) as conn:
            revision = self.store.revision(conn, course_id, revision_id)
            self._active(self.store.latest(conn, course_id), revision_id)
            topic = next((item for item in revision.schedule.topics if item.id == topic_id), None)
            if not topic:
                raise WorkspaceNotFound("Roadmap topic not found.")
            previous = next((item for item in self.store.topics(conn, course_id) if item.topic_id == topic_id), None)
            confidence = data.confidence if "confidence" in data.model_fields_set else (
                previous.confidence if previous else topic.preparation_level)
            completed = data.completed if data.completed is not None else bool(previous and previous.completed)
            self.store.save_topic(conn, course_id, TopicProgress(
                topic_id=topic_id, title=topic.title, completed=completed, confidence=confidence, updated_at=self.clock(),
            ))
            return self._view(conn, course_id, revision)

    def record_attempt(self, course_id: str, revision_id: str, data: AttemptInput) -> RoadmapView:
        revision = self.view(course_id, revision_id).revision
        analysis = self.exams.result(course_id, revision.analysis_id)
        question = next((item for item in analysis.questions if item.id == data.question_id), None)
        if not question:
            raise WorkspaceNotFound("Question is absent from this analysis.")
        year = next((paper.year for paper in analysis.papers if paper.id == question.paper_id), None)
        attempt = QuestionAttempt(
            **data.model_dump(), topic_ids=question.topic_ids, question_label=question.label,
            paper_year=year, recorded_at=self.clock(),
        )
        with self.store.connect(write=True) as conn:
            self.store.save_attempt(conn, course_id, attempt)
            return self._view(conn, course_id, revision)
