"""TDD API and OpenAPI contract tests for SlidePilot."""

from fastapi.testclient import TestClient

from app.generation.synthesizer import MockStudySynthesizerAdapter
from app.main import create_app
from app.workspace.repository import InMemoryStudyRepository


def _client() -> TestClient:
    app = create_app(
        repository=InMemoryStudyRepository(),
        synthesizer_adapter=MockStudySynthesizerAdapter(),
    )
    return TestClient(app)


def test_health_and_openapi_contract_expose_all_required_endpoints() -> None:
    client = _client()

    health = client.get("/api/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "ok"
    assert "synthesizer_mode" in body

    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    spec = openapi.json()
    expected_paths = {
        "/api/health",
        "/api/plans/generate",
        "/api/plans",
        "/api/plans/{plan_id}",
        "/api/plans/{plan_id}/rebudget",
        "/api/plans/{plan_id}/phases/{phase_id}",
        "/api/plans/{plan_id}/export",
        "/api/activity",
    }
    assert expected_paths.issubset(set(spec["paths"].keys()))

    docs = client.get("/docs")
    assert docs.status_code == 200


def test_generate_demo_plan_rebudget_progress_and_export_lifecycle() -> None:
    client = _client()

    res = client.post(
        "/api/plans/generate",
        data={
            "sample_id": "adversarial_search_demo",
            "syllabus_text": "Alpha-Beta pruning",
            "available_minutes": "45",
            "study_mode": "ct_prep",
            "retrieval_strategy": "bm25",
        },
    )
    assert res.status_code == 201
    plan = res.json()
    plan_id = plan["id"]
    assert plan["total_allocated_minutes"] <= 45
    assert len(plan["slide_analyses"]) == 15
    assert len(plan["phases"]) >= 2

    # Rebudget minutes-only (tight 20 min)
    rebudget = client.post(
        f"/api/plans/{plan_id}/rebudget",
        json={"available_minutes": 20, "study_mode": "ct_prep"},
    )
    assert rebudget.status_code == 200
    assert rebudget.json()["total_allocated_minutes"] <= 20

    # Rebudget mode change (deep_mastery -> 3 questions/phase)
    mode_switch = client.post(
        f"/api/plans/{plan_id}/rebudget",
        json={"available_minutes": 60, "study_mode": "deep_mastery"},
    )
    assert mode_switch.status_code == 200
    updated_plan = mode_switch.json()
    assert updated_plan["study_mode"] == "deep_mastery"
    assert len(updated_plan["phases"][0]["self_check_questions"]) == 3

    # Update phase progress and confidence -> triggers observers & activity
    phase_id = updated_plan["phases"][0]["id"]
    patch = client.patch(
        f"/api/plans/{plan_id}/phases/{phase_id}",
        json={"completed": True, "confidence_rating": 2},
    )
    assert patch.status_code == 200
    patched = patch.json()
    assert patched["completion_pct"] > 0
    assert phase_id in patched["low_confidence_phase_ids"]

    activity = client.get("/api/activity")
    assert activity.status_code == 200
    assert any(ev["plan_id"] == plan_id for ev in activity.json())

    # Export in all 3 formats
    for fmt, expected_marker in [
        ("markdown", "# Study Plan:"),
        ("json", '"phases"'),
        ("ics", "BEGIN:VCALENDAR"),
    ]:
        exp = client.get(f"/api/plans/{plan_id}/export?format={fmt}")
        assert exp.status_code == 200
        assert expected_marker in exp.text

    # Delete
    deleted = client.delete(f"/api/plans/{plan_id}")
    assert deleted.status_code == 200
    assert client.get(f"/api/plans/{plan_id}").status_code == 404


def test_generate_from_uploaded_file_and_error_handling() -> None:
    client = _client()

    md_bytes = b"# Intro\n\nHi\n\n---\n\n# Core Math\n\nLoss L = sum(y - yhat) <= epsilon."
    res = client.post(
        "/api/plans/generate",
        files={"file": ("lecture.md", md_bytes, "text/markdown")},
        data={"available_minutes": "30", "study_mode": "quick_cram"},
    )
    assert res.status_code == 201
    assert res.json()["title"] == "Intro"

    # Invalid file extension -> 422
    bad_file = client.post(
        "/api/plans/generate",
        files={"file": ("bad.pptx", b"data", "application/octet-stream")},
        data={"available_minutes": "30"},
    )
    assert bad_file.status_code == 422

    # Missing file and sample_id -> 422
    missing = client.post("/api/plans/generate", data={"available_minutes": "30"})
    assert missing.status_code == 422

    # Invalid confidence_rating outside 1..5 -> 422
    plan_id = res.json()["id"]
    phase_id = res.json()["phases"][0]["id"]
    bad_conf = client.patch(
        f"/api/plans/{plan_id}/phases/{phase_id}",
        json={"confidence_rating": 9},
    )
    assert bad_conf.status_code == 422
    assert client.patch(f"/api/plans/{plan_id}/phases/nonexistent", json={"completed": True}).status_code == 404

    # Invalid study_mode, unknown sample_id, and missing export plan -> 422 / 404
    assert (
        client.post(
            "/api/plans/generate",
            data={"sample_id": "adversarial_search_demo", "study_mode": "invalid_mode"},
        ).status_code
        == 422
    )
    assert client.post("/api/plans/generate", data={"sample_id": "missing_sample"}).status_code == 422
    assert client.get("/api/plans/missing-id/export?format=markdown").status_code == 404
