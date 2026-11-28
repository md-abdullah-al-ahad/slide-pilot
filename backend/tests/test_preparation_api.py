"""API, revision, persistence, provider and export tests with synthetic course packs."""

from datetime import date, datetime, timedelta, timezone
import json
import re

from fastapi.testclient import TestClient
import pytest

from app.final_exam.adapters import ProviderFailure
from app.final_exam.models import AnalysisRequest
from app.generation.synthesizer import GroundedLocalSynthesizerAdapter
from app.main import create_app
from app.workspace.library import CourseLibrary
from app.workspace.repository import SqliteStudyRepository

from test_final_exam import LECTURES, SYLLABUS, add, drain, paper

TODAY = date(2026, 10, 20)


class GuidanceProvider:
    key = "synthetic-roadmap-provider"

    def __init__(self, mode="valid"):
        self.mode = mode
        self.calls = 0

    def complete(self, prompt, schema, pdf_page):
        assert pdf_page is None
        self.calls += 1
        if self.mode == "offline":
            raise ProviderFailure(retryable=True)
        inputs = json.loads(prompt.split("Evidence (JSON):\n", 1)[1])
        row = next(topic for topic in inputs["topics"] if topic["sources"][0]["quote"])
        anchor = " ".join(row["sources"][0]["quote"].split())[:35].strip()
        return json.dumps({"topics": [{
            "topic_id": row["topic_id"],
            "complexity": 3, "depth_hint": "deep_dive",
            "actions": [{
                "category": "understand", "instruction": f"Explain “{anchor}” and check what the conditions imply.",
                "completion": "Give a source-grounded explanation and justify one assumption.",
                "source_ids": [0 if self.mode == "valid" else 999], "anchor": anchor,
            }],
        }]})


@pytest.fixture
def system(tmp_path):
    db = tmp_path / "workspace.db"
    library = CourseLibrary(db, tmp_path / "files")
    app = create_app(SqliteStudyRepository(db), GroundedLocalSynthesizerAdapter(), course_library=library)
    clock = [datetime(2026, 10, 20, 9, tzinfo=timezone.utc)]
    app.state.roadmaps.clock = lambda: clock[0]
    course = library.create_course("Synthetic engineering")
    add(library, course.id, "syllabus.md", "syllabus", SYLLABUS)
    add(library, course.id, "lecture.md", "lecture", LECTURES)
    add(library, course.id, "past.txt", "past_paper", paper(2024))
    analysis = app.state.final_exam.begin(course.id, AnalysisRequest())
    drain(library, app.state.final_exam)
    return app, TestClient(app), library, course.id, analysis.id, clock


def config(exam=TODAY + timedelta(days=6), daily=120):
    return {
        "exam_date": exam.isoformat(), "start_date": TODAY.isoformat(), "daily_minutes": daily,
        "session_minutes": 25, "daily_start": "09:00", "timezone": "Asia/Dhaka",
    }


def start(client, url, analysis_id, settings=None, **options):
    response = client.post(url, json={"analysis_id": analysis_id, "settings": settings or config(), **options})
    assert response.status_code == 200, response.text
    return response.json()


def test_roadmap_progress_replans_without_processing_the_analysis(system, monkeypatch):
    app, client, library, course, analysis_id, clock = system
    drafts = f"/api/courses/{course}/roadmaps"
    analysis = app.state.final_exam.result(course, analysis_id)
    topic = next(item for item in analysis.topics if item.title == "Sampling")
    question = next(item for item in analysis.questions if item.topic_ids and item.kind == "numerical")

    def forbidden(*args, **kwargs):
        pytest.fail("Roadmap changed documents or ran examination inference")

    monkeypatch.setattr(app.state.final_exam, "_analyze", forbidden)
    monkeypatch.setattr(library, "get_pages", forbidden)
    provider = GuidanceProvider()
    app.state.roadmaps.provider = lambda: provider
    initial = start(client, drafts, analysis_id, use_model=True)
    revision = initial["revision"]
    url = f"{drafts}/{revision['id']}"
    assert provider.calls == 1
    assert initial["overview"]["total_topics"] == len(analysis.topics)
    assert any(row["guidance"]["method"] == "assisted" for row in revision["schedule"]["topics"])
    assert client.get(drafts).json()[0]["number"] == 1
    assert client.get(f"/api/courses/wrong/roadmaps/{revision['id']}").status_code == 404
    assert client.post(drafts, json={"analysis_id": analysis_id, "settings": config()}).status_code == 409
    assert start(client, drafts, analysis_id, previous_revision_id=revision["id"], use_model=True)["revision"]["id"] == revision["id"]

    tasks = [task for day in revision["schedule"]["days"] for task in day["tasks"]]
    task = next(item for item in tasks if item["kind"] == "study" and item["topic_ids"] == [topic.id])
    assert client.patch(f"{url}/tasks/absent", json={"status": "completed"}).status_code == 404
    assert client.patch(f"{url}/tasks/{task['id']}", json={"status": "completed", "actual_minutes": 11}).json()["overview"]["spent_minutes"] == 11
    assert client.patch(f"{url}/tasks/{task['id']}", json={"status": "completed"}).json()["overview"]["spent_minutes"] == 11
    assert client.patch(f"{url}/topics/{topic.id}", json={"confidence": 2, "completed": True}).json()["overview"]["completed_topics"] == 1
    payload = {"attempt_id": "synthetic-attempt", "question_id": question.id, "outcome": "stuck", "note": "Lost the input assumption"}
    assert client.post(f"{url}/attempts", json=payload).status_code == 200
    assert len(client.post(f"{url}/attempts", json=payload).json()["attempts"]) == 1
    assert client.post(f"{url}/attempts", json={**payload, "outcome": "solved"}).status_code == 409

    clock[0] += timedelta(days=1)
    updated = start(client, drafts, analysis_id, config(TODAY + timedelta(days=4), daily=55),
                    previous_revision_id=revision["id"], use_model=True)
    assert provider.calls == 1
    assert updated["revision"]["number"] == 2 and updated["revision"]["parent_id"] == revision["id"]
    assert updated["overview"]["spent_minutes"] == 11 and updated["overview"]["attempted_questions"] == 1
    assert updated["overview"]["missed_tasks"] > 0
    assert topic.id in updated["overview"]["weak_topic_ids"]
    assert "Examination moved" in " ".join(updated["revision"]["change_summary"])
    assert all(day["date"] >= (TODAY + timedelta(days=1)).isoformat() for day in updated["revision"]["schedule"]["days"])
    assert not any(item["kind"] == "study" and topic.id in item["topic_ids"]
                   for day in updated["revision"]["schedule"]["days"] for item in day["tasks"])
    assert client.patch(f"{url}/tasks/{task['id']}", json={"status": "pending"}).status_code == 409
    assert client.get(url).json()["revision"] == revision

    restarted = create_app(SqliteStudyRepository(library.database_path), GroundedLocalSynthesizerAdapter(), course_library=library)
    restarted.state.roadmaps.clock = app.state.roadmaps.clock
    restored = TestClient(restarted).get(f"{drafts}/{updated['revision']['id']}").json()
    assert restored["overview"] == updated["overview"]
    assert restored["attempts"] == updated["attempts"]


@pytest.mark.parametrize("mode", ["invalid", "offline"])
def test_unvalidated_or_unavailable_model_yields_grounded_fallback(system, mode):
    app, client, _, course, analysis_id, _ = system
    provider = GuidanceProvider(mode)
    app.state.roadmaps.provider = lambda: provider
    view = start(client, f"/api/courses/{course}/roadmaps", analysis_id, use_model=True)
    assert provider.calls == 2
    schedule = view["revision"]["schedule"]
    assert all(row["guidance"]["method"] == "snapshot" for row in schedule["topics"])
    assert any("unavailable or unverified" in warning for warning in schedule["warnings"])
    assert all(guide["sources"] and guide["actions"] for guide in (topic["guidance"] for topic in schedule["topics"]))


def test_switching_analysis_keeps_progress_and_exports_are_valid(system):
    app, client, library, course, analysis_id, _ = system
    drafts = f"/api/courses/{course}/roadmaps"
    view = start(client, drafts, analysis_id)
    revision = view["revision"]
    question = revision["schedule"]["questions"][0]
    rev_path = f"{drafts}/{revision['id']}"
    assert client.post(f"{rev_path}/attempts", json={
        "attempt_id": "actual-1", "question_id": question["id"], "outcome": "solved",
    }).status_code == 200
    add(library, course, "second-paper.txt", "past_paper", paper(2023, "Calculate", 5))
    revised_analysis = app.state.final_exam.begin(course, AnalysisRequest())
    drain(library, app.state.final_exam)
    newer = start(client, drafts, revised_analysis.id, previous_revision_id=revision["id"])
    assert newer["overview"]["attempted_questions"] == 1
    assert newer["revision"]["analysis_id"] == revised_analysis.id

    path = f"{drafts}/{newer['revision']['id']}/export"
    markdown = client.get(path, params={"format": "markdown"})
    assert markdown.headers["content-type"].startswith("text/markdown")
    assert "Academic Importance" in markdown.text and "Question" in markdown.text
    assert "/original" in markdown.text and "Completion check" in markdown.text
    data = client.get(path, params={"format": "json"}).json()
    assert data["revision"]["id"] == newer["revision"]["id"] and data["attempts"][0]["outcome"] == "solved"

    calendar = client.get(path, params={"format": "ics"})
    assert calendar.status_code == 200 and calendar.headers["content-type"].startswith("text/calendar")
    assert all(len(line) <= 75 for line in calendar.content.split(b"\r\n"))
    unfolded = re.sub(r"\r\n[ \t]", "", calendar.text)
    assert unfolded.startswith("BEGIN:VCALENDAR\r\n")
    assert "DTSTART:20261020T030000Z" in unfolded
    assert "DESCRIPTION:" in unfolded and "/original" in unfolded
    assert unfolded.count("BEGIN:VEVENT") == sum(len(day["tasks"]) for day in data["revision"]["schedule"]["days"])
    assert client.get(path, params={"format": "docx"}).status_code == 422
