"""TDD tests for Module 5: SQLite/InMemory Repository, Observers, and PlanExporterFactory."""

from pathlib import Path
import json

import pytest

from app.ingestion.adapters import MarkdownSlideAdapter
from app.models import StudyPhase, StudyPlan
from app.reporting.exporters import PlanExporterFactory
from app.retrieval.rag import Bm25SlideRetrievalStrategy
from app.rules.engine import analyze_slides, pack_phases
from app.workspace.observers import (
    PlanProgressObserver,
    ProgressSubject,
    StudyLogObserver,
)
from app.workspace.repository import InMemoryStudyRepository, SqliteStudyRepository


def _build_sample_plan(plan_id: str = "plan-1") -> StudyPlan:
    md = (
        "# Title\n\nIntro\n\n---\n\n"
        "# Minimax Definition\n\nMINIMAX(s) = max utility over actions.\n\n---\n\n"
        "# Alpha-Beta Pruning\n\nPrune when alpha >= beta in O(b^(m/2))."
    )
    deck = MarkdownSlideAdapter().parse(md.encode("utf-8"), "sample.md")
    retrieval = Bm25SlideRetrievalStrategy()
    analyses = analyze_slides(deck, {s.slide_no: 0.2 for s in deck.slides})
    updated, drafts = pack_phases(deck, analyses, retrieval, available_minutes=30)
    phases = tuple(
        StudyPhase(
            id=f"{plan_id}-p{d.phase_index}",
            phase_index=d.phase_index,
            phase_title=f"Phase {d.phase_index}",
            slide_numbers=d.slide_numbers,
            allocated_minutes=d.allocated_minutes,
            primary_depth=d.primary_depth,
            concepts_to_study=("Minimax", "Alpha-Beta"),
            what_to_focus="Focus on minimax backup and pruning cutoffs.",
            what_to_skim="Skim introductory motivation bullets.",
            cross_refs=d.cross_refs,
            self_check_questions=("When does alpha-beta prune?",),
        )
        for d in drafts
    )
    return StudyPlan(
        id=plan_id,
        title=deck.title,
        source_format=deck.source_format,
        study_mode="ct_prep",
        retrieval_strategy="bm25",
        available_minutes=30,
        total_allocated_minutes=sum(p.allocated_minutes for p in phases),
        created_at="2026-11-27T16:40:00Z",
        deck=deck,
        syllabus_text="Alpha-Beta",
        slide_analyses=updated,
        phases=phases,
    )


@pytest.mark.parametrize("repo_kind", ["memory", "sqlite"])
def test_repository_roundtrip_and_observer_progress_updates(repo_kind: str, tmp_path: Path) -> None:
    repo = (
        InMemoryStudyRepository()
        if repo_kind == "memory"
        else SqliteStudyRepository(tmp_path / "study.db")
    )
    plan = _build_sample_plan()
    repo.save_plan(plan)

    loaded = repo.get_plan(plan.id)
    assert loaded is not None
    assert loaded.title == plan.title
    assert len(loaded.deck.slides) == 3
    assert loaded.syllabus_text == "Alpha-Beta"
    assert len(loaded.phases) == len(plan.phases)

    subject = ProgressSubject()
    progress_obs = PlanProgressObserver()
    log_obs = StudyLogObserver(repo, now_fn=lambda: "2026-11-27T16:45:00Z")
    subject.attach(progress_obs)
    subject.attach(log_obs)

    first_phase = loaded.phases[0]
    updated_plan = repo.update_phase(plan.id, first_phase.id, completed=True, confidence_rating=2)
    assert updated_plan is not None
    subject.notify(updated_plan, first_phase.id)

    summary = progress_obs.latest_summary[plan.id]
    assert summary["completion_pct"] > 0
    assert first_phase.id in summary["low_confidence_phase_ids"]

    events = repo.list_activity()
    assert len(events) == 1
    assert events[0].plan_id == plan.id

    assert repo.delete_plan(plan.id) is True
    assert repo.get_plan(plan.id) is None


def test_exporter_factory_generates_markdown_json_and_ics() -> None:
    plan = _build_sample_plan()

    md = PlanExporterFactory.create("markdown").export(plan)
    assert "# Study Plan:" in md
    assert "Phase 1" in md

    raw_json = PlanExporterFactory.create("json").export(plan)
    parsed = json.loads(raw_json)
    assert parsed["id"] == plan.id
    assert len(parsed["phases"]) == len(plan.phases)

    ics = PlanExporterFactory.create("ics").export(plan)
    assert "BEGIN:VCALENDAR" in ics
    assert "BEGIN:VEVENT" in ics
    assert "END:VCALENDAR" in ics

    with pytest.raises(ValueError, match="Unsupported export format"):
        PlanExporterFactory.create("docx")
