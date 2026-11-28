"""Additive SQLite persistence for analysis jobs, cache and immutable result revisions."""

from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import json
import sqlite3
import time
from uuid import uuid4

from app.final_exam.models import AnalysisRequest, AnalysisResult, Corrections, RunSummary
from app.workspace.library import CourseLibrary, WorkspaceNotFound

_LEASE = 300


class ExamStore:
    def __init__(self, library: CourseLibrary) -> None:
        self.library = library

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self.library.database_path)) as conn, conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            yield conn

    def initialize(self) -> None:
        with self._connect() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS final_exam_runs (
                    id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    parent_id TEXT REFERENCES final_exam_runs(id),
                    syllabus_document_id TEXT NOT NULL REFERENCES course_documents(id),
                    documents_json TEXT NOT NULL,
                    request_json TEXT NOT NULL,
                    corrections_json TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    status TEXT NOT NULL CHECK (status IN ('queued','processing','ready','failed')),
                    created_at TEXT NOT NULL,
                    lease_until REAL,
                    lease_token TEXT,
                    result_json TEXT,
                    error TEXT,
                    FOREIGN KEY (owner_id, course_id) REFERENCES courses(owner_id, id)
                );
                CREATE INDEX IF NOT EXISTS final_exam_by_course
                    ON final_exam_runs(owner_id, course_id, created_at DESC);
                CREATE UNIQUE INDEX IF NOT EXISTS final_exam_active_fingerprint
                    ON final_exam_runs(owner_id, course_id, fingerprint)
                    WHERE status IN ('queued','processing');
                CREATE TABLE IF NOT EXISTS final_exam_cache (
                    owner_id TEXT NOT NULL,
                    key TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    PRIMARY KEY (owner_id, key)
                );
                CREATE TABLE IF NOT EXISTS final_exam_model_usage (
                    owner_id TEXT NOT NULL,
                    adapter TEXT NOT NULL,
                    day TEXT NOT NULL,
                    calls INTEGER NOT NULL DEFAULT 0,
                    paused_until REAL NOT NULL DEFAULT 0,
                    PRIMARY KEY (owner_id, adapter, day)
                );
            """)

    def begin(
        self, course_id: str, document_ids: list[str], request: AnalysisRequest,
        edits: Corrections, parent_id: str | None = None,
    ) -> RunSummary:
        request_json = json.dumps(request.model_dump(mode="json"), sort_keys=True)
        corrections_json = json.dumps(edits.model_dump(mode="json"), sort_keys=True)
        documents_json = json.dumps(sorted(document_ids))
        digest = sha256("\0".join((request_json, corrections_json, documents_json)).encode()).hexdigest()
        owner = self.library.owner_id
        with self._connect() as conn:
            row = conn.execute("""
                INSERT INTO final_exam_runs
                   (id, owner_id, course_id, parent_id, syllabus_document_id, documents_json, request_json,
                    corrections_json, fingerprint, created_at, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued') ON CONFLICT DO NOTHING
                RETURNING id, parent_id, syllabus_document_id, status, created_at, error
            """, (uuid4().hex, owner, course_id, parent_id, request.syllabus_document_id, documents_json,
                  request_json, corrections_json, digest, datetime.now(timezone.utc).isoformat())).fetchone()
            if row is None:
                row = conn.execute("""
                    SELECT id, parent_id, syllabus_document_id, status, created_at, error FROM final_exam_runs
                    WHERE owner_id = ? AND course_id = ? AND fingerprint = ? AND status IN ('queued','processing')
                """, (owner, course_id, digest)).fetchone()
        return RunSummary(**row)

    def list_runs(self, course_id: str) -> list[RunSummary]:
        self.library.list_documents(course_id)
        with self._connect() as conn:
            records = conn.execute("""
                SELECT id, parent_id, syllabus_document_id, status, created_at, error FROM final_exam_runs
                WHERE owner_id = ? AND course_id = ? ORDER BY created_at DESC LIMIT 30
            """, (self.library.owner_id, course_id)).fetchall()
        return [RunSummary(**row) for row in records]

    def get_run(self, course_id: str, run_id: str) -> sqlite3.Row:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM final_exam_runs WHERE owner_id = ? AND course_id = ? AND id = ?",
                               (self.library.owner_id, course_id, run_id)).fetchone()
        if row is None:
            raise WorkspaceNotFound("Analysis not found.")
        return row

    def summary(self, row: sqlite3.Row) -> RunSummary:
        return RunSummary(**{field: row[field] for field in RunSummary.model_fields})

    def claim(self) -> sqlite3.Row | None:
        now = time.time()
        with self._connect() as conn:
            return conn.execute("""
                UPDATE final_exam_runs SET status = 'processing', lease_until = ?, lease_token = ?
                WHERE id = (
                    SELECT r.id FROM final_exam_runs r
                    WHERE owner_id = ? AND (r.status = 'queued' OR (r.status = 'processing' AND lease_until <= ?))
                    AND NOT EXISTS (
                        SELECT 1 FROM json_each(r.documents_json) j
                        JOIN course_documents d ON d.id = j.value AND d.owner_id = r.owner_id
                        JOIN document_extractions e USING (owner_id, digest, format)
                        WHERE e.status IN ('queued','processing')
                    )
                    ORDER BY r.created_at LIMIT 1
                )
                RETURNING *
            """, (now + _LEASE, uuid4().hex, self.library.owner_id, now)).fetchone()

    def renew(self, job: sqlite3.Row) -> None:
        with self._connect() as conn:
            updated = conn.execute("""
                UPDATE final_exam_runs SET lease_until = ?
                WHERE owner_id = ? AND id = ? AND lease_token = ?
            """, (time.time() + _LEASE, self.library.owner_id, job["id"], job["lease_token"]))
        if not updated.rowcount:
            raise LeaseExpired

    def finish(self, job: sqlite3.Row, result: AnalysisResult | None, error: str | None = None) -> bool:
        with self._connect() as conn:
            cursor = conn.execute("""
                UPDATE final_exam_runs SET status = ?, result_json = ?, error = ?, lease_token = NULL, lease_until = NULL
                WHERE owner_id = ? AND id = ? AND lease_token = ?
            """, ("ready" if result else "failed", result.model_dump_json() if result else None, error,
                  self.library.owner_id, job["id"], job["lease_token"]))
        return bool(cursor.rowcount)

    def cached(self, key: str) -> str | None:
        with self._connect() as conn:
            row = conn.execute("SELECT payload FROM final_exam_cache WHERE owner_id = ? AND key = ?",
                               (self.library.owner_id, key)).fetchone()
        return row["payload"] if row else None

    def cache(self, key: str, payload: str) -> None:
        with self._connect() as conn:
            conn.execute("INSERT OR REPLACE INTO final_exam_cache VALUES (?, ?, ?)", (self.library.owner_id, key, payload))

    def reserve_model_call(self, adapter: str, daily_limit: int) -> bool:
        day = datetime.now(timezone.utc).date().isoformat()
        with self._connect() as conn:
            row = conn.execute("""
                INSERT INTO final_exam_model_usage (owner_id, adapter, day, calls) VALUES (?, ?, ?, 1)
                ON CONFLICT (owner_id, adapter, day) DO UPDATE SET calls = calls + 1
                WHERE calls < ? AND paused_until <= ? RETURNING calls
            """, (self.library.owner_id, adapter, day, daily_limit, time.time())).fetchone()
        return row is not None

    def pause_model(self, adapter: str, seconds: int) -> None:
        day = datetime.now(timezone.utc).date().isoformat()
        with self._connect() as conn:
            conn.execute("""
                UPDATE final_exam_model_usage SET paused_until = MAX(paused_until, ?)
                WHERE owner_id = ? AND adapter = ? AND day = ?
            """, (time.time() + seconds, self.library.owner_id, adapter, day))


class LeaseExpired(RuntimeError):
    """Another worker owns this run."""
