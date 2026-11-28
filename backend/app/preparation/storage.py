"""Owner-scoped roadmap and progress persistence in the existing SQLite file."""

from collections.abc import Iterator
from contextlib import contextmanager, closing
import sqlite3

from app.preparation.models import QuestionAttempt, RevisionSummary, RoadmapRevision, TaskProgress, TopicProgress
from app.workspace.library import CourseLibrary, WorkspaceNotFound


class RoadmapConflict(RuntimeError):
    """A newer roadmap revision or a different attempt already exists."""


class RoadmapStore:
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
                CREATE TABLE IF NOT EXISTS preparation_revisions (
                    id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    analysis_id TEXT NOT NULL REFERENCES final_exam_runs(id),
                    parent_id TEXT REFERENCES preparation_revisions(id),
                    number INTEGER NOT NULL,
                    summary TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    FOREIGN KEY(owner_id, course_id) REFERENCES courses(owner_id, id),
                    UNIQUE(owner_id, course_id, number)
                );
                CREATE INDEX IF NOT EXISTS preparation_revision_by_analysis
                    ON preparation_revisions(owner_id, course_id, analysis_id, number DESC);
                CREATE TABLE IF NOT EXISTS preparation_topics (
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    topic_id TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    PRIMARY KEY(owner_id, course_id, topic_id),
                    FOREIGN KEY(owner_id, course_id) REFERENCES courses(owner_id, id)
                );
                CREATE TABLE IF NOT EXISTS preparation_task_progress (
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    revision_id TEXT NOT NULL REFERENCES preparation_revisions(id),
                    task_id TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    PRIMARY KEY(owner_id, course_id, revision_id, task_id),
                    FOREIGN KEY(owner_id, course_id) REFERENCES courses(owner_id, id)
                );
                CREATE TABLE IF NOT EXISTS preparation_attempts (
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    attempt_id TEXT NOT NULL,
                    recorded_at TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    PRIMARY KEY(owner_id, course_id, attempt_id),
                    FOREIGN KEY(owner_id, course_id) REFERENCES courses(owner_id, id)
                );
            """)

    def list_revisions(self, course_id: str) -> list[RevisionSummary]:
        self.library.list_documents(course_id)
        with self.connect() as conn:
            rows = conn.execute("""
                SELECT summary FROM preparation_revisions
                WHERE owner_id = ? AND course_id = ? ORDER BY number DESC
            """, (self.library.owner_id, course_id)).fetchall()
        return [RevisionSummary.model_validate_json(row["summary"]) for row in rows]

    def latest(
        self, conn: sqlite3.Connection, course_id: str, analysis_id: str | None = None,
    ) -> RoadmapRevision | None:
        condition = " AND analysis_id = ?" if analysis_id else ""
        params = [self.library.owner_id, course_id] + ([analysis_id] if analysis_id else [])
        row = conn.execute(
            "SELECT payload FROM preparation_revisions WHERE owner_id = ? AND course_id = ?" + condition
            + " ORDER BY number DESC LIMIT 1", params,
        ).fetchone()
        return RoadmapRevision.model_validate_json(row["payload"]) if row else None

    def revision(self, conn: sqlite3.Connection, course_id: str, revision_id: str) -> RoadmapRevision:
        row = conn.execute("""
            SELECT payload FROM preparation_revisions WHERE owner_id = ? AND course_id = ? AND id = ?
        """, (self.library.owner_id, course_id, revision_id)).fetchone()
        if row is None:
            raise WorkspaceNotFound("Roadmap revision not found.")
        return RoadmapRevision.model_validate_json(row["payload"])

    def insert(self, conn: sqlite3.Connection, course_id: str, item: RoadmapRevision) -> None:
        fields = RevisionSummary.model_fields
        metadata = RevisionSummary(**{name: getattr(item, name) for name in fields})
        conn.execute("""
            INSERT INTO preparation_revisions
              (id, owner_id, course_id, analysis_id, parent_id, number, summary, payload)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (item.id, self.library.owner_id, course_id, item.analysis_id, item.parent_id, item.number,
              metadata.model_dump_json(), item.model_dump_json()))

    def topics(self, conn: sqlite3.Connection, course_id: str) -> list[TopicProgress]:
        rows = conn.execute("SELECT payload FROM preparation_topics WHERE owner_id = ? AND course_id = ? ORDER BY topic_id",
                            (self.library.owner_id, course_id))
        return [TopicProgress.model_validate_json(row["payload"]) for row in rows]

    def save_topic(self, conn: sqlite3.Connection, course_id: str, item: TopicProgress) -> None:
        conn.execute("""
            INSERT INTO preparation_topics (owner_id, course_id, topic_id, payload) VALUES (?, ?, ?, ?)
            ON CONFLICT (owner_id, course_id, topic_id) DO UPDATE SET payload = excluded.payload
        """, (self.library.owner_id, course_id, item.topic_id, item.model_dump_json()))

    def task_progress(self, conn: sqlite3.Connection, course_id: str) -> list[TaskProgress]:
        rows = conn.execute("""
            SELECT payload FROM preparation_task_progress WHERE owner_id = ? AND course_id = ? ORDER BY rowid
        """, (self.library.owner_id, course_id))
        return [TaskProgress.model_validate_json(row["payload"]) for row in rows]

    def save_task(self, conn: sqlite3.Connection, course_id: str, item: TaskProgress) -> None:
        conn.execute("""
            INSERT INTO preparation_task_progress (owner_id, course_id, revision_id, task_id, payload) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (owner_id, course_id, revision_id, task_id) DO UPDATE SET payload = excluded.payload
        """, (self.library.owner_id, course_id, item.revision_id, item.task.id, item.model_dump_json()))

    def reset_task(self, conn: sqlite3.Connection, course_id: str, revision_id: str, task_id: str) -> None:
        conn.execute("""
            DELETE FROM preparation_task_progress WHERE owner_id = ? AND course_id = ? AND revision_id = ? AND task_id = ?
        """, (self.library.owner_id, course_id, revision_id, task_id))

    def attempts(self, conn: sqlite3.Connection, course_id: str) -> list[QuestionAttempt]:
        rows = conn.execute("""
            SELECT payload FROM preparation_attempts WHERE owner_id = ? AND course_id = ? ORDER BY recorded_at, rowid
        """, (self.library.owner_id, course_id))
        return [QuestionAttempt.model_validate_json(row["payload"]) for row in rows]

    def save_attempt(self, conn: sqlite3.Connection, course_id: str, item: QuestionAttempt) -> None:
        params = self.library.owner_id, course_id, item.attempt_id
        current = conn.execute("""
            SELECT payload FROM preparation_attempts WHERE owner_id = ? AND course_id = ? AND attempt_id = ?
        """, params).fetchone()
        if current:
            saved = QuestionAttempt.model_validate_json(current["payload"])
            if (saved.question_id, saved.outcome, saved.note) != (item.question_id, item.outcome, item.note):
                raise RoadmapConflict("This attempt identifier already refers to another result.")
            return
        conn.execute("INSERT INTO preparation_attempts VALUES (?, ?, ?, ?, ?)",
                     (*params, item.recorded_at.isoformat(), item.model_dump_json()))
