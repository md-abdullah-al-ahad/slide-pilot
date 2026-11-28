"""Additive SQLite persistence for examination blueprints, generated papers, and simulation sessions."""

from collections.abc import Iterator
from contextlib import closing, contextmanager
import sqlite3

from app.simulation.models import ExamBlueprint, ExamSummary, GeneratedExam, SimulationSession
from app.workspace.library import CourseLibrary, WorkspaceNotFound


class SimulationStore:
    def __init__(self, library: CourseLibrary) -> None:
        self.library = library

    @contextmanager
    def connect(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self.library.database_path)) as conn, conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            if write:
                conn.execute("BEGIN IMMEDIATE")
            yield conn

    def initialize(self) -> None:
        with self.connect() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS simulation_blueprints (
                    id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    analysis_id TEXT NOT NULL REFERENCES final_exam_runs(id),
                    source_kind TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY (owner_id, course_id) REFERENCES courses(owner_id, id)
                );
                CREATE INDEX IF NOT EXISTS simulation_blueprints_by_analysis
                    ON simulation_blueprints(owner_id, course_id, analysis_id, created_at DESC);
                CREATE TABLE IF NOT EXISTS simulation_exams (
                    id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    analysis_id TEXT NOT NULL REFERENCES final_exam_runs(id),
                    mode TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY (owner_id, course_id) REFERENCES courses(owner_id, id)
                );
                CREATE INDEX IF NOT EXISTS simulation_exams_by_course
                    ON simulation_exams(owner_id, course_id, created_at DESC);
                CREATE TABLE IF NOT EXISTS simulation_sessions (
                    id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    analysis_id TEXT NOT NULL REFERENCES final_exam_runs(id),
                    exam_id TEXT NOT NULL REFERENCES simulation_exams(id),
                    status TEXT NOT NULL CHECK (status IN ('in_progress','paused','completed','timed_out')),
                    started_at TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY (owner_id, course_id) REFERENCES courses(owner_id, id)
                );
                CREATE INDEX IF NOT EXISTS simulation_sessions_by_course
                    ON simulation_sessions(owner_id, course_id, started_at DESC);
            """)

    def latest_blueprint(self, course_id: str, analysis_id: str) -> ExamBlueprint | None:
        with self.connect() as conn:
            row = conn.execute("""
                SELECT payload FROM simulation_blueprints
                WHERE owner_id = ? AND course_id = ? AND analysis_id = ?
                ORDER BY rowid DESC LIMIT 1
            """, (self.library.owner_id, course_id, analysis_id)).fetchone()
        return ExamBlueprint.model_validate_json(row["payload"]) if row else None

    def get_blueprint(self, course_id: str, blueprint_id: str) -> ExamBlueprint:
        with self.connect() as conn:
            row = conn.execute("""
                SELECT payload FROM simulation_blueprints
                WHERE owner_id = ? AND course_id = ? AND id = ?
            """, (self.library.owner_id, course_id, blueprint_id)).fetchone()
        if row is None:
            raise WorkspaceNotFound("Examination blueprint not found.")
        return ExamBlueprint.model_validate_json(row["payload"])

    def save_blueprint(self, course_id: str, blueprint: ExamBlueprint, created_at: str) -> None:
        with self.connect(write=True) as conn:
            conn.execute("""
                INSERT OR REPLACE INTO simulation_blueprints
                    (id, owner_id, course_id, analysis_id, source_kind, created_at, payload)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (blueprint.id, self.library.owner_id, course_id, blueprint.analysis_id,
                  blueprint.source_kind, created_at, blueprint.model_dump_json()))

    def save_exam(self, course_id: str, exam: GeneratedExam) -> None:
        with self.connect(write=True) as conn:
            conn.execute("""
                INSERT OR REPLACE INTO simulation_exams
                    (id, owner_id, course_id, analysis_id, mode, created_at, payload)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (exam.id, self.library.owner_id, course_id, exam.analysis_id,
                  exam.mode, exam.created_at.isoformat(), exam.model_dump_json()))

    def get_exam(self, course_id: str, exam_id: str) -> GeneratedExam:
        with self.connect() as conn:
            row = conn.execute("""
                SELECT payload FROM simulation_exams
                WHERE owner_id = ? AND course_id = ? AND id = ?
            """, (self.library.owner_id, course_id, exam_id)).fetchone()
        if row is None:
            raise WorkspaceNotFound("Examination paper or practice set not found.")
        return GeneratedExam.model_validate_json(row["payload"])

    def list_exams(self, course_id: str) -> list[ExamSummary]:
        self.library.list_documents(course_id)
        with self.connect() as conn:
            rows = conn.execute("""
                SELECT payload FROM simulation_exams
                WHERE owner_id = ? AND course_id = ?
                ORDER BY rowid DESC LIMIT 40
            """, (self.library.owner_id, course_id)).fetchall()
        summaries: list[ExamSummary] = []
        for row in rows:
            exam = GeneratedExam.model_validate_json(row["payload"])
            summaries.append(ExamSummary(
                id=exam.id,
                analysis_id=exam.analysis_id,
                mode=exam.mode,
                title=exam.title,
                is_mock=exam.is_mock,
                contains_ai_questions=exam.contains_ai_questions,
                duration_minutes=exam.duration_minutes,
                total_marks=exam.total_marks,
                question_count=sum(len(section.questions) for section in exam.sections),
                created_at=exam.created_at,
            ))
        return summaries

    def save_session(self, session: SimulationSession) -> None:
        with self.connect(write=True) as conn:
            conn.execute("""
                INSERT OR REPLACE INTO simulation_sessions
                    (id, owner_id, course_id, analysis_id, exam_id, status, started_at, payload)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, (session.id, self.library.owner_id, session.course_id, session.analysis_id,
                  session.exam_id, session.status, session.started_at.isoformat(), session.model_dump_json()))

    def get_session(self, course_id: str, session_id: str) -> SimulationSession:
        with self.connect() as conn:
            row = conn.execute("""
                SELECT payload FROM simulation_sessions
                WHERE owner_id = ? AND course_id = ? AND id = ?
            """, (self.library.owner_id, course_id, session_id)).fetchone()
        if row is None:
            raise WorkspaceNotFound("Simulation session not found.")
        return SimulationSession.model_validate_json(row["payload"])

    def list_sessions(self, course_id: str) -> list[SimulationSession]:
        self.library.list_documents(course_id)
        with self.connect() as conn:
            rows = conn.execute("""
                SELECT payload FROM simulation_sessions
                WHERE owner_id = ? AND course_id = ?
                ORDER BY rowid DESC LIMIT 50
            """, (self.library.owner_id, course_id)).fetchall()
        return [SimulationSession.model_validate_json(row["payload"]) for row in rows]
