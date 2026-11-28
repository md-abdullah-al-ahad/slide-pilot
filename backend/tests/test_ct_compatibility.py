"""Compatibility checks for the released CT API and stored plans."""

from fastapi.testclient import TestClient

from app.generation.synthesizer import GroundedLocalSynthesizerAdapter
from app.main import create_app
from app.workspace.repository import SqliteStudyRepository


def test_existing_ct_plan_survives_app_restart(tmp_path):
    db_path = tmp_path / "existing.db"
    before = TestClient(create_app(
        repository=SqliteStudyRepository(db_path),
        synthesizer_adapter=GroundedLocalSynthesizerAdapter(),
    ))
    response = before.post("/api/plans/generate", data={
        "sample_id": "adversarial_search_demo",
        "available_minutes": 60,
    })
    assert response.status_code == 201
    plan = response.json()
    plan_url = f"/api/plans/{plan['id']}"
    phase_id = plan["phases"][0]["id"]
    progress = before.patch(f"{plan_url}/phases/{phase_id}", json={
        "completed": True,
        "confidence_rating": 2,
    })
    assert progress.status_code == 200
    saved_plan = progress.json()
    assert saved_plan["phases"][0]["completed"]
    assert saved_plan["low_confidence_phase_ids"] == [phase_id]

    formats = ("markdown", "json", "ics")
    exports = {
        fmt: before.get(f"{plan_url}/export", params={"format": fmt})
        for fmt in formats
    }

    after = TestClient(create_app(
        repository=SqliteStudyRepository(db_path),
        synthesizer_adapter=GroundedLocalSynthesizerAdapter(),
    ))
    assert after.get(plan_url).json() == saved_plan
    summary = after.get("/api/plans").json()[0]
    assert summary["id"] == plan["id"]
    assert summary["completed_phases"] == 1
    assert summary["study_mode"] == "ct_prep"
    activity = after.get("/api/activity", params={"plan_id": plan["id"]}).json()
    assert [entry["event_type"] for entry in activity] == ["phase_progress", "plan_generated"]

    for fmt, original in exports.items():
        exported = after.get(f"{plan_url}/export", params={"format": fmt})
        assert exported.status_code == original.status_code == 200
        assert exported.headers["content-disposition"] == original.headers["content-disposition"]
        assert exported.headers["content-type"] == original.headers["content-type"]
        assert exported.content == original.content
