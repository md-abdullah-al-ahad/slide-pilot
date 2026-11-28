"""API, timer, persistence, practice modes, post-exam review, and roadmap integration tests."""

from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
import pytest

from app.final_exam.models import AnalysisRequest
from app.generation.synthesizer import GroundedLocalSynthesizerAdapter
from app.main import create_app
from app.workspace.library import CourseLibrary
from app.workspace.repository import SqliteStudyRepository
from test_final_exam import LECTURES, SYLLABUS, add, drain, paper


@pytest.fixture
def sim_env(tmp_path):
    db = tmp_path / "sim.db"
    library = CourseLibrary(db, tmp_path / "files")
    app = create_app(SqliteStudyRepository(db), GroundedLocalSynthesizerAdapter(), course_library=library)
    clock = [datetime(2026, 11, 1, 9, 0, tzinfo=timezone.utc)]
    app.state.roadmaps.clock = lambda: clock[0]
    app.state.simulation.clock = lambda: clock[0]
    course = library.create_course("Simulation Signals")
    add(library, course.id, "syllabus.md", "syllabus", SYLLABUS)
    add(library, course.id, "lecture.md", "lecture", LECTURES)
    add(library, course.id, "2023.txt", "past_paper", paper(2023))
    add(library, course.id, "2024.txt", "past_paper", paper(2024, "Calculate", 7))
    run = app.state.final_exam.begin(course.id, AnalysisRequest())
    drain(library, app.state.final_exam)
    return app, TestClient(app), library, course.id, run.id, clock


def test_practice_modes_preserve_original_wording_and_sources(sim_env):
    app, client, _, course_id, run_id, _ = sim_env
    analysis = app.state.final_exam.result(course_id, run_id)
    base = f"/api/courses/{course_id}/simulations"
    paper_id = next(p.id for p in analysis.papers if p.year == 2024)
    topic_id = next(t.id for t in analysis.topics if t.title == "Sampling")
    family_id = analysis.families[0].id

    orig = client.post(f"{base}/practice", json={"analysis_id": run_id, "kind": "original_paper", "paper_id": paper_id})
    assert orig.status_code == 200, orig.text
    orig_body = orig.json()
    assert orig_body["mode"] == "original_paper" and not orig_body["is_mock"]
    assert any("x = 7" in q["text"] for sec in orig_body["sections"] for q in sec["questions"])

    for kind, extra in [
        ("topic", {"topic_ids": [topic_id]}),
        ("family", {"family_id": family_id}),
        ("high_priority", {}),
        ("mixed", {}),
    ]:
        res = client.post(f"{base}/practice", json={"analysis_id": run_id, "kind": kind, **extra})
        assert res.status_code == 200, res.text
        assert res.json()["sections"][0]["questions"]

    # Weak topics requires recorded weaknesses first
    assert client.post(f"{base}/practice", json={"analysis_id": run_id, "kind": "weak_topics"}).status_code == 422


def test_mock_session_timer_selection_review_and_roadmap_integration(sim_env, monkeypatch):
    app, client, library, course_id, run_id, clock = sim_env
    base = f"/api/courses/{course_id}/simulations"

    bp_res = client.get(f"{base}/blueprint", params={"analysis_id": run_id})
    assert bp_res.status_code == 200
    bp = bp_res.json()
    assert bp["source_kind"] == "historically_inferred" and bp["total_marks"] == 30

    mock_res = client.post(f"{base}/mocks", json={"analysis_id": run_id, "mode": "historical_mock", "use_model": False})
    assert mock_res.status_code == 200, mock_res.text
    exam = mock_res.json()
    assert exam["is_mock"] and exam["validation"]["valid"]
    assert client.get(f"{base}/exams/{exam['id']}").status_code == 200
    assert client.get(f"{base}/exams").json()[0]["id"] == exam["id"]

    sess_res = client.post(f"{base}/sessions", json={"exam_id": exam["id"]})
    assert sess_res.status_code == 200
    session = sess_res.json()
    sid = session["id"]
    assert session["status"] == "in_progress" and session["remaining_seconds"] == 7200
    # Section B requires choosing 1 of 2 -> initially 0 selected in Section B so selection_valid is False
    assert not session["selection_valid"]

    sec_b_qs = session["exam"]["sections"][1]["questions"]
    chosen_q = sec_b_qs[0]
    responses = dict(session["responses"])
    responses[chosen_q["id"]] = {
        "question_id": chosen_q["id"],
        "selected": True,
        "attempted": True,
        "marked_for_review": False,
        "note": "Solved on sheet 2",
    }
    clock[0] += timedelta(minutes=15)
    saved = client.patch(f"{base}/sessions/{sid}", json={"action": "save_progress", "responses": responses, "elapsed_seconds": 900})
    assert saved.status_code == 200
    assert saved.json()["selection_valid"] and saved.json()["selected_marks"] == 30

    # Pause & resume timer
    paused = client.patch(f"{base}/sessions/{sid}", json={"action": "pause", "elapsed_seconds": 900}).json()
    assert paused["status"] == "paused"
    clock[0] += timedelta(minutes=20)
    assert client.get(f"{base}/sessions/{sid}").json()["remaining_seconds"] == 6300
    resumed = client.patch(f"{base}/sessions/{sid}", json={"action": "resume"}).json()
    assert resumed["status"] == "in_progress"

    # Advancing past remaining duration auto-times out the session
    clock[0] += timedelta(minutes=120)
    timed_out = client.get(f"{base}/sessions/{sid}").json()
    assert timed_out["status"] == "timed_out" and timed_out["remaining_seconds"] == 0
    assert client.patch(f"{base}/sessions/{sid}", json={"action": "save_progress"}).status_code == 422

    # Post-exam review & roadmap integration (must not re-run document analysis)
    def forbidden(*args, **kwargs):
        pytest.fail("Roadmap integration must not reprocess documents or analysis")

    monkeypatch.setattr(app.state.final_exam, "_analyze", forbidden)
    monkeypatch.setattr(library, "get_pages", forbidden)

    sec_a_q = session["exam"]["sections"][0]["questions"][0]
    review = client.post(f"{base}/sessions/{sid}/review", json={
        "outcomes": [
            {"question_id": sec_a_q["id"], "outcome": "solved", "self_assessed_marks": 10},
            {"question_id": chosen_q["id"], "outcome": "stuck", "self_assessed_marks": 4, "time_difficulty": True, "weakness_note": "Forgot cutoff formula"},
        ],
        "time_management_difficulty": True,
        "conceptual_weaknesses": ["Sampling scaling step"],
        "sync_to_roadmap": True,
    })
    assert review.status_code == 200, review.text
    rev_body = review.json()["review"]
    assert rev_body["assessment_basis"] == "self_reported"
    assert rev_body["self_reported_marks_earned"] == 14
    assert rev_body["synced_to_roadmap"] and rev_body["weak_topic_ids"]

    # Weak topics practice now works!
    weak_prac = client.post(f"{base}/practice", json={"analysis_id": run_id, "kind": "weak_topics"})
    assert weak_prac.status_code == 200

    # Schedule roadmap incorporating mock exam, review, and weak outcomes
    roadmap_res = client.post(f"/api/courses/{course_id}/roadmaps", json={
        "analysis_id": run_id,
        "settings": {
            "exam_date": (date(2026, 11, 1) + timedelta(days=7)).isoformat(),
            "start_date": "2026-11-01",
            "daily_minutes": 180,
            "session_minutes": 40,
            "daily_start": "09:00",
            "timezone": "UTC",
        },
        "include_mock_exams": 1,
        "include_mock_review_minutes": 30,
        "apply_simulation_outcomes": True,
    })
    assert roadmap_res.status_code == 200, roadmap_res.text
    roadmap = roadmap_res.json()
    tasks = [t for day in roadmap["revision"]["schedule"]["days"] for t in day["tasks"]]
    assert any(t["kind"] == "mock_exam" for t in tasks)
    assert any(t["kind"] == "mock_review" for t in tasks)
    assert set(rev_body["weak_topic_ids"]) <= set(roadmap["overview"]["weak_topic_ids"])

    # Restart persistence check
    restarted = TestClient(create_app(SqliteStudyRepository(library.database_path), GroundedLocalSynthesizerAdapter(), course_library=library))
    sessions_after = restarted.get(f"{base}/sessions").json()
    assert len(sessions_after) == 1 and sessions_after[0]["has_review"]
    assert restarted.get(f"{base}/sessions/{sid}").json()["review"]["self_reported_marks_earned"] == 14
