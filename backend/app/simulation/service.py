"""Application service for blueprints, practice, mock generation, simulation timer, and review."""

from collections.abc import Callable
from datetime import datetime, timezone
from uuid import uuid4

from app.final_exam.adapters import ModelAssistant, SemanticProvider, configured_provider
from app.final_exam.models import PageEvidence
from app.final_exam.service import FinalExamService
from app.preparation.models import QuestionAttempt
from app.preparation.service import RoadmapService
from app.simulation.blueprint import build_blueprint, validate_and_apply_adjustment
from app.simulation.generator import generate_ai_mock, generate_historical_mock
from app.simulation.models import (
    BlueprintAdjustmentRequest,
    ExamBlueprint,
    ExamSummary,
    GeneratedExam,
    MockRequest,
    PracticeRequest,
    QuestionResponseState,
    ReviewSubmitRequest,
    SessionSummary,
    SessionUpdateRequest,
    SimulationSession,
)
from app.simulation.practice import build_practice_set
from app.simulation.review import build_post_exam_review
from app.simulation.storage import SimulationStore
from app.workspace.library import WorkspaceNotFound


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _evaluate_selection(
    exam: GeneratedExam,
    responses: dict[str, QuestionResponseState],
) -> tuple[float, bool, list[str]]:
    selected_marks = 0.0
    errors: list[str] = []
    for sec in exam.sections:
        selected_qs = [
            q for q in sec.questions
            if responses.get(q.id, QuestionResponseState(question_id=q.id)).selected
        ]
        selected_labels = {q.label for q in selected_qs}
        for label in sec.compulsory_labels:
            if label not in selected_labels:
                errors.append(f"{sec.title}: question {label} is compulsory.")
        if sec.selection_mode == "all":
            if len(selected_qs) != len(sec.questions):
                errors.append(f"{sec.title}: all {len(sec.questions)} questions must be selected ({len(selected_qs)} selected).")
        else:
            if len(selected_qs) != sec.required_count:
                errors.append(f"{sec.title}: select {sec.required_count} questions ({len(selected_qs)} selected).")
        selected_marks += sum(q.marks or 0.0 for q in selected_qs)
    return round(selected_marks, 2), not errors, errors


class SimulationService:
    def __init__(
        self,
        exams: FinalExamService,
        roadmaps: RoadmapService,
        *,
        provider: Callable[[], SemanticProvider | None] = configured_provider,
        clock: Callable[[], datetime] = _now,
    ) -> None:
        self.exams = exams
        self.roadmaps = roadmaps
        self.store = SimulationStore(exams.library)
        self.provider = provider
        self.clock = clock

    def initialize(self) -> None:
        self.store.initialize()

    def _assistant(self) -> ModelAssistant | None:
        prov = self.provider()
        return ModelAssistant(self.exams.store, prov, lambda: None) if prov else None

    def _weak_topics(self, course_id: str) -> set[str]:
        weak: set[str] = set()
        with self.roadmaps.store.connect() as conn:
            for item in self.roadmaps.store.topics(conn, course_id):
                if item.confidence is not None and item.confidence <= 2:
                    weak.add(item.topic_id)
            attempts = self.roadmaps.store.attempts(conn, course_id)
            latest = {a.question_id: a for a in attempts if a.outcome != "reviewed"}
            for a in latest.values():
                if a.outcome in ("partial", "stuck"):
                    weak.update(a.topic_ids)
        for sess in self.store.list_sessions(course_id):
            if sess.review:
                weak.update(sess.review.weak_topic_ids)
        return weak

    def get_blueprint(self, course_id: str, analysis_id: str) -> ExamBlueprint:
        analysis = self.exams.result(course_id, analysis_id)
        if existing := self.store.latest_blueprint(course_id, analysis_id):
            return existing
        pages: list[PageEvidence] = []
        try:
            doc_pages = self.exams.library.get_pages(course_id, analysis.syllabus_document_id)
            pages = [PageEvidence(number=p.number, text=p.text, method="embedded") for p in doc_pages]
        except WorkspaceNotFound:
            pages = []
        blueprint = build_blueprint(analysis, analysis_id, pages)
        self.store.save_blueprint(course_id, blueprint, self.clock().isoformat())
        return blueprint

    def adjust_blueprint(self, course_id: str, payload: BlueprintAdjustmentRequest) -> ExamBlueprint:
        existing = self.get_blueprint(course_id, payload.analysis_id)
        adjusted = validate_and_apply_adjustment(existing, payload)
        self.store.save_blueprint(course_id, adjusted, self.clock().isoformat())
        return adjusted

    def create_practice(self, course_id: str, payload: PracticeRequest) -> GeneratedExam:
        analysis = self.exams.result(course_id, payload.analysis_id)
        weak = self._weak_topics(course_id)
        exam = build_practice_set(analysis, payload.analysis_id, payload, weak, self.clock())
        self.store.save_exam(course_id, exam)
        return exam

    def create_mock(self, course_id: str, payload: MockRequest) -> GeneratedExam:
        analysis = self.exams.result(course_id, payload.analysis_id)
        blueprint = (
            self.store.get_blueprint(course_id, payload.blueprint_id)
            if payload.blueprint_id
            else self.get_blueprint(course_id, payload.analysis_id)
        )
        if blueprint.analysis_id != payload.analysis_id:
            raise ValueError("Selected blueprint belongs to a different analysis.")
        weak = self._weak_topics(course_id)
        assistant = self._assistant() if payload.use_model else None
        if payload.mode == "historical_mock":
            exam = generate_historical_mock(
                analysis,
                payload.analysis_id,
                blueprint,
                weak,
                self.clock(),
                allow_practice_fallback=payload.allow_practice_fallback,
                model=assistant,
                semantic_check=False,
            )
        else:
            exam = generate_ai_mock(
                analysis,
                payload.analysis_id,
                blueprint,
                weak,
                assistant,
                self.clock(),
                allow_practice_fallback=payload.allow_practice_fallback,
            )
        self.store.save_exam(course_id, exam)
        return exam

    def list_exams(self, course_id: str) -> list[ExamSummary]:
        return self.store.list_exams(course_id)

    def get_exam(self, course_id: str, exam_id: str) -> GeneratedExam:
        return self.store.get_exam(course_id, exam_id)

    def _sync_timer(self, session: SimulationSession) -> SimulationSession:
        now = self.clock()
        if session.status == "in_progress" and session.last_resumed_at is not None:
            delta = max(0, int((now - session.last_resumed_at).total_seconds()))
            live_elapsed = session.elapsed_seconds + delta
            if session.duration_seconds is not None and live_elapsed >= session.duration_seconds:
                session = session.model_copy(update={
                    "status": "timed_out",
                    "elapsed_seconds": session.duration_seconds,
                    "remaining_seconds": 0,
                    "last_resumed_at": None,
                    "completed_at": session.completed_at or now,
                })
                self.store.save_session(session)
                return session
            remaining = (session.duration_seconds - live_elapsed) if session.duration_seconds is not None else None
            return session.model_copy(update={"elapsed_seconds": live_elapsed, "remaining_seconds": remaining})
        remaining = (
            max(0, session.duration_seconds - session.elapsed_seconds)
            if session.duration_seconds is not None
            else None
        )
        return session.model_copy(update={"remaining_seconds": remaining})

    def start_session(self, course_id: str, exam_id: str) -> SimulationSession:
        exam = self.store.get_exam(course_id, exam_id)
        now = self.clock()
        duration_seconds = exam.duration_minutes * 60 if exam.duration_minutes is not None else None
        responses: dict[str, QuestionResponseState] = {}
        for sec in exam.sections:
            for q in sec.questions:
                responses[q.id] = QuestionResponseState(
                    question_id=q.id,
                    selected=(sec.selection_mode == "all" or q.compulsory),
                )
        selected_marks, valid, errors = _evaluate_selection(exam, responses)
        session = SimulationSession(
            id=uuid4().hex,
            course_id=course_id,
            analysis_id=exam.analysis_id,
            exam_id=exam.id,
            exam=exam,
            status="in_progress",
            duration_seconds=duration_seconds,
            elapsed_seconds=0,
            remaining_seconds=duration_seconds,
            started_at=now,
            last_resumed_at=now,
            responses=responses,
            selected_marks=selected_marks,
            selection_valid=valid,
            selection_errors=errors,
        )
        self.store.save_session(session)
        return session

    def get_session(self, course_id: str, session_id: str) -> SimulationSession:
        session = self.store.get_session(course_id, session_id)
        return self._sync_timer(session)

    def list_sessions(self, course_id: str) -> list[SessionSummary]:
        summaries: list[SessionSummary] = []
        for raw in self.store.list_sessions(course_id):
            sess = self._sync_timer(raw)
            attempted = sum(1 for r in sess.responses.values() if r.attempted)
            total_q = sum(len(sec.questions) for sec in sess.exam.sections)
            summaries.append(SessionSummary(
                id=sess.id,
                exam_id=sess.exam_id,
                analysis_id=sess.analysis_id,
                title=sess.exam.title,
                mode=sess.exam.mode,
                status=sess.status,
                is_mock=sess.exam.is_mock,
                contains_ai_questions=sess.exam.contains_ai_questions,
                duration_minutes=sess.exam.duration_minutes,
                total_marks=sess.exam.total_marks,
                selected_marks=sess.selected_marks,
                attempted_count=attempted,
                total_questions=total_q,
                has_review=sess.review is not None,
                started_at=sess.started_at,
                completed_at=sess.completed_at,
            ))
        return summaries

    def update_session(self, course_id: str, session_id: str, payload: SessionUpdateRequest) -> SimulationSession:
        raw = self.store.get_session(course_id, session_id)
        session = self._sync_timer(raw)
        now = self.clock()

        if session.status in ("completed", "timed_out") and payload.action in ("pause", "resume", "save_progress"):
            raise ValueError("Cannot modify responses or timer after the examination session has ended.")

        responses = dict(session.responses)
        if payload.responses is not None:
            valid_qids = {q.id for sec in session.exam.sections for q in sec.questions}
            if not set(payload.responses) <= valid_qids:
                raise ValueError("Responses must refer to questions in this examination.")
            for qid, state in payload.responses.items():
                responses[qid] = state.model_copy(update={"question_id": qid})

        selected_marks, valid, errors = _evaluate_selection(session.exam, responses)
        elapsed = payload.elapsed_seconds if payload.elapsed_seconds is not None else session.elapsed_seconds
        if session.duration_seconds is not None:
            elapsed = min(session.duration_seconds, elapsed)

        status = session.status
        last_resumed = session.last_resumed_at
        completed_at = session.completed_at

        if payload.action == "pause" and status == "in_progress":
            status = "paused"
            last_resumed = None
        elif payload.action == "resume" and status == "paused":
            status = "in_progress"
            last_resumed = now
        elif payload.action == "complete":
            status = "completed"
            last_resumed = None
            completed_at = completed_at or now
        elif payload.action == "time_out":
            status = "timed_out"
            if session.duration_seconds is not None:
                elapsed = session.duration_seconds
            last_resumed = None
            completed_at = completed_at or now
        elif status == "in_progress":
            last_resumed = now

        remaining = (
            max(0, session.duration_seconds - elapsed)
            if session.duration_seconds is not None
            else None
        )
        updated = session.model_copy(update={
            "status": status,
            "elapsed_seconds": elapsed,
            "remaining_seconds": remaining,
            "last_resumed_at": last_resumed,
            "completed_at": completed_at,
            "responses": responses,
            "selected_marks": selected_marks,
            "selection_valid": valid,
            "selection_errors": errors,
        })
        self.store.save_session(updated)
        return updated

    def submit_review(self, course_id: str, session_id: str, payload: ReviewSubmitRequest) -> SimulationSession:
        session = self._sync_timer(self.store.get_session(course_id, session_id))
        if session.status not in ("completed", "timed_out"):
            raise ValueError("Complete or finish the examination session before submitting a post-exam review.")

        analysis = self.exams.result(course_id, session.analysis_id)
        assistant = self._assistant() if payload.use_model else None
        review = build_post_exam_review(session.exam, analysis, payload, self.clock(), model=assistant)

        if payload.sync_to_roadmap:
            questions_by_id = {q.id: q for sec in session.exam.sections for q in sec.questions}
            analysis_questions = {q.id: q for q in analysis.questions}
            papers = {p.id: p for p in analysis.papers}
            with self.roadmaps.store.connect(write=True) as conn:
                for item in payload.outcomes:
                    if item.outcome == "unattempted":
                        continue
                    eq = questions_by_id[item.question_id]
                    if eq.source_question_id and eq.source_question_id in analysis_questions:
                        aq = analysis_questions[eq.source_question_id]
                        year = papers[aq.paper_id].year if aq.paper_id in papers else None
                        attempt = QuestionAttempt(
                            attempt_id=f"sim-{session.id}-{item.question_id}",
                            question_id=aq.id,
                            outcome=item.outcome,
                            note=item.weakness_note or f"Simulation ({session.exam.mode})",
                            topic_ids=aq.topic_ids,
                            question_label=aq.label,
                            paper_year=year,
                            recorded_at=self.clock(),
                        )
                        self.roadmaps.store.save_attempt(conn, course_id, attempt)
            review = review.model_copy(update={"synced_to_roadmap": True})

        updated = session.model_copy(update={"review": review})
        self.store.save_session(updated)
        return updated
