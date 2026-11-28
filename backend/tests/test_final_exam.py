"""Final Exam API, history and scoring integration using synthetic course packs."""

from fastapi.testclient import TestClient
import pytest

from app.final_exam.models import AnalysisRequest
from app.final_exam.service import FinalExamService, _validated_reflow
from app.final_exam.storage import LeaseExpired
from app.generation.synthesizer import GroundedLocalSynthesizerAdapter
from app.main import create_app
from app.workspace.library import CourseLibrary
from app.workspace.repository import SqliteStudyRepository

SYLLABUS = """# Syllabus
Course Code: EXM 210
## Signal processing
- Sampling (core)
- Quantization
- Spectral theory
- Practical applications
Spectral theory requires Sampling.
"""

OLD_SYLLABUS = """# Syllabus
## Signal processing
- Sampling
- Analog modulators
"""

LECTURES = """# Sampling
Sampling is the method of converting a continuous signal into a discrete representation.
Worked example: Sampling with x = 4.
# Quantization
Quantization.
# Analog modulators
Analog modulators apply a continuous carrier.
"""


def paper(year: int, action: str = "Compute", number: int = 4) -> str:
    return f"""Course Code: EXM 210
Course Name: Signal Analysis
Academic Year: {year}
Session: Spring
Duration: 2 hours
Total Marks: 30
Section A
Answer all questions.
1. Sampling and quantization [10]
(a) Define sampling. [4]
(b) Compare sampling and quantization. [6]
Section B
Answer any one question.
2. {action} the sampling response when x = {number}. [20]
3. Explain spectral theory with Figure 1. [20]
"""


@pytest.fixture
def system(tmp_path, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("SLIDEPILOT_FINAL_GEMINI_MODEL", raising=False)
    path = tmp_path / "workspace.db"
    library = CourseLibrary(path, tmp_path / "files")
    app = create_app(SqliteStudyRepository(path), GroundedLocalSynthesizerAdapter(), course_library=library)
    client = TestClient(app)
    course = library.create_course("Synthetic engineering")
    return client, library, FinalExamService(library), course.id


def add(library, course_id, title, role, content):
    return library.add_document(course_id, title, role, content.encode())


def drain(library, service):
    while library.process_next():
        pass
    while service.process_next():
        pass


def test_analyze_course_and_expose_searchable_evidence(system):
    client, library, service, course_id = system
    base = f"/api/courses/{course_id}/analyses"
    syllabus = add(library, course_id, "syllabus.md", "syllabus", SYLLABUS)
    add(library, course_id, "old-syllabus.md", "syllabus", OLD_SYLLABUS)
    lecture = add(library, course_id, "lecture.md", "lecture", LECTURES)
    add(library, course_id, "materials.txt", "supporting_material", "Spectral theory\nA worked example of spectral theory and the formula y = 3.")
    add(library, course_id, "2023.txt", "past_paper", paper(2023))
    add(library, course_id, "2023-copy.md", "past_paper", paper(2023) + "\n\n")
    add(library, course_id, "2024.txt", "past_paper", paper(2024, "Calculate", 7))
    add(library, course_id, "incomplete.txt", "past_paper", paper(2025) + "\nPage 1 of 2\n")

    assert client.post(base, json={}).status_code == 422
    queued = client.post(base, json={"syllabus_document_id": syllabus.id})
    assert queued.status_code == 202, queued.text
    run_id = queued.json()["id"]
    assert client.post(base, json={"syllabus_document_id": syllabus.id}).json()["id"] == run_id
    assert client.get(f"{base}/{run_id}/result").status_code == 409
    assert client.post(f"{base}/{run_id}/corrections", json={}).status_code == 409
    assert not service.process_next()
    drain(library, service)
    assert client.get(f"{base}/{run_id}").json()["status"] == "ready"
    assert client.get(base).json()[0]["id"] == run_id
    result = service.result(course_id, run_id)

    topics = {topic.title: topic for topic in result.topics}
    sampling = topics["Sampling"]
    assessment = {row.topic_id: row for row in result.topic_assessments}
    assert assessment[sampling.id].coverage == "complete"
    assert assessment[topics["Quantization"].id].coverage == "partial"
    assert assessment[topics["Practical applications"].id].coverage == "missing"
    assert assessment[sampling.id].matches[0].source.document_id == lecture.id
    assert result.outside_material[0].source.document_id == lecture.id
    assert result.prerequisites[0].prerequisite_id == sampling.id

    historical = result.history
    assert (historical.frequency_papers, historical.marks_papers, historical.required_papers) == (2, 2, 2)
    assert historical.offered_marks == 100
    assert historical.unallocated_marks == 12
    sampling_stats = next(row for row in historical.topic_history if row.topic_id == sampling.id)
    assert (sampling_stats.offered_marks, sampling_stats.required_min, sampling_stats.required_max) == (48, 8, 48)
    assert [year.year for year in historical.years] == [2023, 2024]
    assert historical.modalities["numerical"] == 2
    assert historical.question_types["comparison"] == 2
    assert historical.co_occurrence
    assert len(historical.structures) == 1
    assert "2 of 2" in historical.structure_inference
    assert assessment[sampling.id].priority_components["historical_marks"] > 0
    assert assessment[sampling.id].academic_importance > assessment[topics["Practical applications"].id].academic_importance

    notices = {notice.code for notice in result.notices}
    assert {"duplicate_paper", "pages_missing"} <= notices
    family = next(family for family in result.families if any(member.relation == "method_variant" for member in family.members))
    assert family.appearances == 2 and family.years == [2023, 2024]
    bank_url = f"{base}/{run_id}/questions"
    bank = client.get(bank_url, params={
        "topic_id": topics["Signal processing"].id, "year": 2024, "session": "SPRING", "kind": "numerical",
        "min_marks": 15, "max_marks": 25, "search": "response", "family_id": family.id,
        "recurring": "true", "relevance": "current", "sort": "priority",
        "min_priority": 10, "limit": 3,
    })
    assert bank.status_code == 200, bank.text
    assert bank.json()["total"] == 1
    found = bank.json()["items"][0]
    assert found["text"].endswith("x = 7.")
    ref = found["sources"][0]
    original = client.get(f"/api/courses/{course_id}/documents/{ref['document_id']}/original")
    assert original.status_code == 200 and "x = 7." in original.text
    assert client.get(bank_url, params={"min_marks": 4, "max_marks": 1}).status_code == 422
    assert client.get(bank_url, params={"offset": 1000}).json()["items"] == []
    assert client.get(f"/api/courses/wrong/analyses/{run_id}").status_code == 404


def test_revisions_correct_sources_and_topics_without_replacing_previous_result(system):
    client, library, service, course_id = system
    syllabus = add(library, course_id, "syllabus.md", "syllabus", SYLLABUS)
    doc = add(library, course_id, "2024.txt", "past_paper", paper(2024).replace("[4]", "(unreadable mark)"))
    run = service.begin(course_id, AnalysisRequest())
    drain(library, service)
    old = service.result(course_id, run.id)
    assert old.history.unallocated_marks == 10
    assert any(notice.code == "subpart_mark_unknown" for notice in old.notices)
    topic = next(topic for topic in old.topics if topic.title == "Sampling")
    question = next(question for question in old.questions if question.label == "1.a")
    url = f"/api/courses/{course_id}/analyses/{run.id}/corrections"
    assert client.post(url, json={"pages": [{"document_id": doc.id, "page": 2, "text": "Invalid"}]}).status_code == 422
    assert client.post(url, json={"topics": {topic.id: {
        "title": "Sampling", "parent_id": topic.id, "emphasis": "core", "concept": "practical",
    }}}).status_code == 422
    patch = client.post(url, json={
        "questions": {question.id: {"marks": 4, "topic_ids": [topic.id], "relevance": "current"}},
        "topics": {topic.id: {"title": "Sampling", "parent_id": topic.parent_id, "emphasis": "core", "concept": "mathematical"}},
    })
    assert patch.status_code == 202, patch.text
    assert patch.json()["parent_id"] == run.id
    assert service.process_next()
    revised = service.result(course_id, patch.json()["id"])
    assert revised.history.marks_papers == 1
    assert revised.syllabus_document_id == syllabus.id
    corrected = next(q for q in revised.questions if q.id == question.id)
    assert corrected.mapping_method == "corrected" and corrected.marks_source is None
    assert revised.history.unallocated_marks == 6
    assert service.result(course_id, run.id).history.unallocated_marks == 10


def test_no_papers_useful_and_preparation_weights_are_separate(system):
    client, library, service, course_id = system
    add(library, course_id, "syllabus.md", "syllabus", SYLLABUS)
    add(library, course_id, "lecture.md", "lecture", LECTURES)
    first = service.begin(course_id, AnalysisRequest())
    drain(library, service)
    prior = service.result(course_id, first.id)
    assert prior.history.frequency_papers == 0
    assert {notice.code for notice in prior.notices} == {"no_history"}
    assert all(score.academic_importance >= 40 and score.preparation_priority > 0 for score in prior.topic_assessments)
    score = prior.topic_assessments[0]
    request = {"preparation": {score.topic_id: 0}}
    next_run = client.post(f"/api/courses/{course_id}/analyses", json=request).json()["id"]
    assert service.process_next()
    current = next(row for row in service.result(course_id, next_run).topic_assessments if row.topic_id == score.topic_id)
    assert current.academic_importance == score.academic_importance
    assert current.preparation_priority > score.preparation_priority


def test_worker_reclaims_expired_job_and_rejects_stale_write(system, monkeypatch):
    _, library, service, course_id = system
    add(library, course_id, "syllabus.md", "syllabus", SYLLABUS)
    run = service.begin(course_id, AnalysisRequest())
    assert library.process_next()
    from app.final_exam import storage

    real_time = storage.time.time()
    monkeypatch.setattr(storage.time, "time", lambda: real_time)
    previous = service.store.claim()
    assert previous["id"] == run.id
    assert not service.process_next()
    monkeypatch.setattr(storage.time, "time", lambda: real_time + storage._LEASE + 1)
    restarted = FinalExamService(library)
    restarted.initialize()
    assert restarted.process_next()
    assert restarted.result(course_id, run.id).topics
    assert not service.store.finish(previous, None, "stale")
    with pytest.raises(LeaseExpired):
        service.store.renew(previous)


def test_reflow_requires_same_quantities_and_operators():
    assert _validated_reflow("A x = 2.\n4 marks", "4 marks\nA x=2.")
    assert not _validated_reflow("a = 2.", "a + 2.")
    assert not _validated_reflow("a = 2.", "a = 3.")


def test_choice_totals_and_sitting_identity_remain_separate(system):
    _, library, service, course_id = system
    add(library, course_id, "syllabus.md", "syllabus", SYLLABUS)
    mixed = """Course Code: EXM 210
Academic Year: 2024
Session: Spring
Total Marks: 10
Answer any one question.
1. Define sampling. [10]
2. Explain spectral theory. [15]
"""
    add(library, course_id, "variant-a.txt", "past_paper", mixed)
    add(library, course_id, "variant-b.txt", "past_paper", mixed.replace("Explain spectral theory.", "Define quantization."))
    run = service.begin(course_id, AnalysisRequest())
    drain(library, service)
    result = service.result(course_id, run.id)
    assert result.history.marks_papers == 2
    assert result.history.required_papers == 0
    assert result.history.offered_marks == 50
    assert not result.families
    assert {notice.code for notice in result.notices} >= {"paper_total_mismatch"}


def test_explicit_outside_scope_and_material_dependency(system):
    _, library, service, course_id = system
    add(library, course_id, "syllabus.md", "syllabus", SYLLABUS)
    add(library, course_id, "lecture.txt", "lecture",
        "Quantization builds on Sampling.\nReference only: Analog multiplexing is outside the current syllabus.")
    run = service.begin(course_id, AnalysisRequest())
    drain(library, service)
    result = service.result(course_id, run.id)
    topics = {topic.id: topic.title for topic in result.topics}
    assert ("Quantization", "Sampling") in {
        (topics[edge.topic_id], topics[edge.prerequisite_id]) for edge in result.prerequisites
    }
    assert result.outside_material[0].source.first_line == 2


def test_semantic_topic_link_requires_real_anchor_and_candidate(system):
    from app.final_exam.adapters import ModelAssistant
    from app.final_exam.mapping import map_questions
    from app.final_exam.models import Question, Source, Topic

    _, _, service, _ = system
    ref = Source(document_id="test", page=1, quote="core foundation")
    topic = Topic(id="sampling", title="Sampling", source=ref)
    question = Question(id="question", paper_id="paper", section_id="", label="1",
                        text="Explain how continuous signals become discrete.", sources=[ref])

    class Provider:
        key = "synthetic-semantic-link"
        outputs = iter([
            '{"topic_ids":["invented-id"],"outside":false,"anchor":"continuous signals"}',
            '{"topic_ids":["sampling"],"outside":false,"anchor":"continuous signals"}',
        ])
        def complete(self, prompt, schema, pdf_page):
            return next(self.outputs)

    model = ModelAssistant(service.store, Provider(), lambda: None)
    map_questions([question], [topic], [], model)
    assert question.topic_ids == ["sampling"] and question.mapping_method == "semantic"
