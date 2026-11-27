"""Repository abstraction and SQLite/InMemory implementations for SlidePilot."""

from abc import ABC, abstractmethod
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict, replace
import json
from pathlib import Path
import sqlite3

from app.models import (
    ActivityEvent,
    CrossReference,
    ParsedDeck,
    SlideAnalysis,
    SlideContent,
    StudyPhase,
    StudyPlan,
)


def _serialize_deck(deck: ParsedDeck) -> str:
    return json.dumps(asdict(deck))


def _deserialize_deck(raw: str) -> ParsedDeck:
    data = json.loads(raw)
    slides = tuple(
        SlideContent(
            slide_no=s["slide_no"],
            title=s["title"],
            raw_text=s["raw_text"],
            word_count=s["word_count"],
            bullet_count=s["bullet_count"],
            formula_token_count=s["formula_token_count"],
            code_line_count=s["code_line_count"],
            key_terms=tuple(s["key_terms"]),
            is_boilerplate=s["is_boilerplate"],
        )
        for s in data["slides"]
    )
    return ParsedDeck(title=data["title"], source_format=data["source_format"], slides=slides)


def _serialize_analyses(analyses: tuple[SlideAnalysis, ...]) -> str:
    return json.dumps([asdict(a) for a in analyses])


def _deserialize_analyses(raw: str) -> tuple[SlideAnalysis, ...]:
    return tuple(
        SlideAnalysis(
            slide_no=a["slide_no"],
            title=a["title"],
            density_score=a["density_score"],
            syllabus_score=a["syllabus_score"],
            depth_tier=a["depth_tier"],
            recommended_minutes=a["recommended_minutes"],
            allocated_minutes=a["allocated_minutes"],
            deferred=a["deferred"],
            reason_tags=tuple(a["reason_tags"]),
        )
        for a in json.loads(raw)
    )


def _serialize_cross_refs(refs: tuple[CrossReference, ...]) -> str:
    return json.dumps([asdict(r) for r in refs])


def _deserialize_cross_refs(raw: str) -> tuple[CrossReference, ...]:
    return tuple(
        CrossReference(
            from_slide_no=r["from_slide_no"],
            to_slide_no=r["to_slide_no"],
            shared_terms=tuple(r["shared_terms"]),
            score=r["score"],
            note=r["note"],
        )
        for r in json.loads(raw)
    )


class StudyRepository(ABC):
    """Persistence boundary for study plans, phases, and activity logs."""

    @abstractmethod
    def save_plan(self, plan: StudyPlan) -> None:
        """Persist or replace a StudyPlan and all of its phases."""

    @abstractmethod
    def get_plan(self, plan_id: str) -> StudyPlan | None:
        """Return a StudyPlan by ID, or None if not found."""

    @abstractmethod
    def list_plans(self) -> list[StudyPlan]:
        """Return all stored study plans ordered newest first."""

    @abstractmethod
    def delete_plan(self, plan_id: str) -> bool:
        """Delete a StudyPlan by ID, returning True if it existed."""

    @abstractmethod
    def update_phase(
        self,
        plan_id: str,
        phase_id: str,
        completed: bool | None = None,
        confidence_rating: int | None = None,
    ) -> StudyPlan | None:
        """Update phase completion/confidence and return the refreshed StudyPlan."""

    @abstractmethod
    def save_activity(self, event: ActivityEvent) -> None:
        """Persist an ActivityEvent."""

    @abstractmethod
    def list_activity(self, plan_id: str | None = None) -> list[ActivityEvent]:
        """Return stored activity events, optionally filtered by plan_id."""


class InMemoryStudyRepository(StudyRepository):
    """In-memory repository used for fast, isolated unit and API tests."""

    def __init__(self) -> None:
        self._plans: dict[str, StudyPlan] = {}
        self._events: list[ActivityEvent] = []

    def save_plan(self, plan: StudyPlan) -> None:
        self._plans[plan.id] = plan

    def get_plan(self, plan_id: str) -> StudyPlan | None:
        return self._plans.get(plan_id)

    def list_plans(self) -> list[StudyPlan]:
        return sorted(self._plans.values(), key=lambda p: p.created_at, reverse=True)

    def delete_plan(self, plan_id: str) -> bool:
        return self._plans.pop(plan_id, None) is not None

    def update_phase(
        self,
        plan_id: str,
        phase_id: str,
        completed: bool | None = None,
        confidence_rating: int | None = None,
    ) -> StudyPlan | None:
        plan = self._plans.get(plan_id)
        if plan is None:
            return None

        found = False
        new_phases: list[StudyPhase] = []
        for phase in plan.phases:
            if phase.id == phase_id:
                found = True
                new_phases.append(
                    replace(
                        phase,
                        completed=phase.completed if completed is None else completed,
                        confidence_rating=(
                            phase.confidence_rating
                            if confidence_rating is None
                            else confidence_rating
                        ),
                    )
                )
            else:
                new_phases.append(phase)

        if not found:
            return None
        updated = replace(plan, phases=tuple(new_phases))
        self._plans[plan_id] = updated
        return updated

    def save_activity(self, event: ActivityEvent) -> None:
        self._events.append(event)

    def list_activity(self, plan_id: str | None = None) -> list[ActivityEvent]:
        events = self._events if plan_id is None else [e for e in self._events if e.plan_id == plan_id]
        return list(reversed(events))


class SqliteStudyRepository(StudyRepository):
    """SQLite-backed StudyRepository using idempotent schema creation."""

    def __init__(self, db_path: str | Path) -> None:
        self._db_path = Path(db_path)
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self._db_path)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS study_plans (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    source_format TEXT NOT NULL,
                    study_mode TEXT NOT NULL,
                    retrieval_strategy TEXT NOT NULL,
                    available_minutes INTEGER NOT NULL,
                    total_allocated_minutes INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    deck_json TEXT NOT NULL,
                    syllabus_text TEXT NOT NULL,
                    analyses_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS study_phases (
                    id TEXT PRIMARY KEY,
                    plan_id TEXT NOT NULL REFERENCES study_plans(id) ON DELETE CASCADE,
                    phase_index INTEGER NOT NULL,
                    phase_title TEXT NOT NULL,
                    slide_numbers_json TEXT NOT NULL,
                    allocated_minutes INTEGER NOT NULL,
                    primary_depth TEXT NOT NULL,
                    concepts_json TEXT NOT NULL,
                    what_to_focus TEXT NOT NULL,
                    what_to_skim TEXT NOT NULL,
                    cross_refs_json TEXT NOT NULL,
                    questions_json TEXT NOT NULL,
                    completed INTEGER NOT NULL DEFAULT 0,
                    confidence_rating INTEGER
                );
                CREATE TABLE IF NOT EXISTS activity_events (
                    id TEXT PRIMARY KEY,
                    plan_id TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    message TEXT NOT NULL,
                    recorded_at TEXT NOT NULL
                );
                """
            )

    def save_plan(self, plan: StudyPlan) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO study_plans (
                    id, title, source_format, study_mode, retrieval_strategy,
                    available_minutes, total_allocated_minutes, created_at,
                    deck_json, syllabus_text, analyses_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    plan.id,
                    plan.title,
                    plan.source_format,
                    plan.study_mode,
                    plan.retrieval_strategy,
                    plan.available_minutes,
                    plan.total_allocated_minutes,
                    plan.created_at,
                    _serialize_deck(plan.deck),
                    plan.syllabus_text,
                    _serialize_analyses(plan.slide_analyses),
                ),
            )
            conn.execute("DELETE FROM study_phases WHERE plan_id = ?", (plan.id,))
            for phase in plan.phases:
                conn.execute(
                    """
                    INSERT INTO study_phases (
                        id, plan_id, phase_index, phase_title, slide_numbers_json,
                        allocated_minutes, primary_depth, concepts_json, what_to_focus,
                        what_to_skim, cross_refs_json, questions_json, completed, confidence_rating
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        phase.id,
                        plan.id,
                        phase.phase_index,
                        phase.phase_title,
                        json.dumps(list(phase.slide_numbers)),
                        phase.allocated_minutes,
                        phase.primary_depth,
                        json.dumps(list(phase.concepts_to_study)),
                        phase.what_to_focus,
                        phase.what_to_skim,
                        _serialize_cross_refs(phase.cross_refs),
                        json.dumps(list(phase.self_check_questions)),
                        1 if phase.completed else 0,
                        phase.confidence_rating,
                    ),
                )

    def _hydrate_plan(self, conn: sqlite3.Connection, row: sqlite3.Row) -> StudyPlan:
        phase_rows = conn.execute(
            "SELECT * FROM study_phases WHERE plan_id = ? ORDER BY phase_index ASC",
            (row["id"],),
        ).fetchall()
        phases = tuple(
            StudyPhase(
                id=p["id"],
                phase_index=p["phase_index"],
                phase_title=p["phase_title"],
                slide_numbers=tuple(json.loads(p["slide_numbers_json"])),
                allocated_minutes=p["allocated_minutes"],
                primary_depth=p["primary_depth"],
                concepts_to_study=tuple(json.loads(p["concepts_json"])),
                what_to_focus=p["what_to_focus"],
                what_to_skim=p["what_to_skim"],
                cross_refs=_deserialize_cross_refs(p["cross_refs_json"]),
                self_check_questions=tuple(json.loads(p["questions_json"])),
                completed=bool(p["completed"]),
                confidence_rating=p["confidence_rating"],
            )
            for p in phase_rows
        )
        return StudyPlan(
            id=row["id"],
            title=row["title"],
            source_format=row["source_format"],
            study_mode=row["study_mode"],
            retrieval_strategy=row["retrieval_strategy"],
            available_minutes=row["available_minutes"],
            total_allocated_minutes=row["total_allocated_minutes"],
            created_at=row["created_at"],
            deck=_deserialize_deck(row["deck_json"]),
            syllabus_text=row["syllabus_text"],
            slide_analyses=_deserialize_analyses(row["analyses_json"]),
            phases=phases,
        )

    def get_plan(self, plan_id: str) -> StudyPlan | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM study_plans WHERE id = ?", (plan_id,)).fetchone()
            if row is None:
                return None
            return self._hydrate_plan(conn, row)

    def list_plans(self) -> list[StudyPlan]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM study_plans ORDER BY created_at DESC").fetchall()
            return [self._hydrate_plan(conn, row) for row in rows]

    def delete_plan(self, plan_id: str) -> bool:
        with self._connect() as conn:
            cursor = conn.execute("DELETE FROM study_plans WHERE id = ?", (plan_id,))
            return cursor.rowcount > 0

    def update_phase(
        self,
        plan_id: str,
        phase_id: str,
        completed: bool | None = None,
        confidence_rating: int | None = None,
    ) -> StudyPlan | None:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT completed, confidence_rating FROM study_phases WHERE id = ? AND plan_id = ?",
                (phase_id, plan_id),
            ).fetchone()
            if existing is None:
                return None
            new_completed = existing["completed"] if completed is None else (1 if completed else 0)
            new_conf = existing["confidence_rating"] if confidence_rating is None else confidence_rating
            conn.execute(
                "UPDATE study_phases SET completed = ?, confidence_rating = ? WHERE id = ? AND plan_id = ?",
                (new_completed, new_conf, phase_id, plan_id),
            )
            row = conn.execute("SELECT * FROM study_plans WHERE id = ?", (plan_id,)).fetchone()
            return self._hydrate_plan(conn, row)

    def save_activity(self, event: ActivityEvent) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO activity_events (id, plan_id, event_type, message, recorded_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (event.id, event.plan_id, event.event_type, event.message, event.recorded_at),
            )

    def list_activity(self, plan_id: str | None = None) -> list[ActivityEvent]:
        with self._connect() as conn:
            if plan_id is None:
                rows = conn.execute(
                    "SELECT * FROM activity_events ORDER BY rowid DESC"
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM activity_events WHERE plan_id = ? ORDER BY rowid DESC",
                    (plan_id,),
                ).fetchall()
            return [
                ActivityEvent(
                    id=r["id"],
                    plan_id=r["plan_id"],
                    event_type=r["event_type"],
                    message=r["message"],
                    recorded_at=r["recorded_at"],
                )
                for r in rows
            ]
