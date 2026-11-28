"""Offline checks for the shared course library using synthetic documents."""

from io import BytesIO

from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
import pytest

from app.generation.synthesizer import GroundedLocalSynthesizerAdapter
from app.main import create_app
from app.service import SlidePilotService
from app.workspace import library as library_module
from app.workspace.library import CourseLibrary, WorkspaceNotFound
from app.workspace.repository import SqliteStudyRepository


@pytest.fixture
def workspace(tmp_path):
    db_path = tmp_path / "slide-pilot.db"
    files = tmp_path / "files"
    library = CourseLibrary(db_path, files)
    repository = SqliteStudyRepository(db_path)
    app = create_app(repository, GroundedLocalSynthesizerAdapter(), course_library=library)
    return TestClient(app), library, db_path, files


def _upload(client, course_url, filename, data, role="lecture"):
    return client.post(f"{course_url}/documents", files={"file": (filename, data)}, data={"role": role})


def _pdf(*pages: str) -> bytes:
    writer = PdfWriter()
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    font_ref = writer._add_object(font)
    for text in pages:
        page = writer.add_blank_page(width=612, height=792)
        if text:
            page[NameObject("/Resources")] = DictionaryObject({
                NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref}),
            })
            stream = DecodedStreamObject()
            stream.set_data(f"BT /F1 12 Tf 20 730 Td ({text}) Tj ET".encode("ascii"))
            page[NameObject("/Contents")] = writer._add_object(stream)
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def test_course_document_reuses_extraction_and_preserves_ct_slide_numbers(workspace, monkeypatch):
    client, library, db_path, files = workspace
    assert client.get("/api/courses").json() == []
    first = client.post("/api/courses", json={"name": "  Signals A  "})
    second = client.post("/api/courses", json={"name": "Signals B"})
    assert first.status_code == second.status_code == 201
    assert [course["name"] for course in client.get("/api/courses").json()] == ["Signals A", "Signals B"]
    first_url = f"/api/courses/{first.json()['id']}"
    second_url = f"/api/courses/{second.json()['id']}"

    content = _pdf("", "Sampling x = 2 gives a concrete study example.", "Frequency y = 4.")
    uploaded = _upload(client, first_url, "lecture.pdf", content)
    assert uploaded.status_code == 202
    document_id = uploaded.json()["id"]
    path = f"{first_url}/documents/{document_id}"
    assert uploaded.json()["status"] == "queued"
    assert client.post(f"{path}/ct-plans", json={}).status_code == 409

    same = _upload(client, first_url, "duplicate.pdf", content)
    assert same.json()["id"] == document_id
    other = _upload(client, second_url, "materials.pdf", content, role="supporting_material")
    assert other.json()["id"] != document_id

    extract = library_module.extract_pdf_pages
    calls = []

    def track_extraction(*args, **kwargs):
        calls.append(args[1])
        return extract(*args, **kwargs)

    monkeypatch.setattr(library_module, "extract_pdf_pages", track_extraction)
    worker = CourseLibrary(db_path, files)
    worker.initialize()
    assert worker.process_next()
    assert not worker.process_next()
    assert len(calls) == 1
    assert len(list(files.glob("*/*"))) == 1

    loaded = client.get(path).json()
    assert (loaded["status"], loaded["page_count"], loaded["text_page_count"]) == ("ready", 3, 2)
    assert client.get(f"{second_url}/documents").json()[0]["status"] == "ready"
    assert client.get(f"{second_url}/documents/{document_id}").status_code == 404
    assert client.get(f"{second_url}/documents/{document_id}/pages").status_code == 404
    assert client.get(f"{second_url}/documents/{document_id}/original").status_code == 404
    assert client.post(f"{second_url}/documents/{document_id}/ct-plans", json={}).status_code == 404

    pages = client.get(f"{path}/pages").json()
    assert [page["number"] for page in pages] == [1, 2, 3]
    assert pages[0]["text"] == ""
    assert pages[1]["text"].startswith("Sampling")
    original = client.get(f"{path}/original")
    assert original.content == content
    assert original.headers["content-type"] == "application/pdf"
    assert original.headers["cache-control"] == "private, no-store"

    plan = client.post(f"{path}/ct-plans", json={"available_minutes": 35})
    assert plan.status_code == 201
    assert [slide["slide_no"] for slide in plan.json()["slide_analyses"]] == [1, 2]
    assert client.get(f"/api/plans/{plan.json()['id']}").json() == plan.json()
    assert len(calls) == 1
    assert client.post(f"{path}/ct-plans", json={"study_mode": "wrong"}).status_code == 422
    assert client.post(f"{path}/ct-plans", json={"available_minutes": 10}).status_code == 422


def test_scan_and_text_locators_are_available_without_gemini(workspace):
    client, library, _, _ = workspace
    course = client.post("/api/courses", json={"name": "Exam documents"}).json()
    course_url = f"/api/courses/{course['id']}"
    parent = f"{course_url}/documents"
    scanned = _upload(client, course_url, "scan.pdf", _pdf("", ""), "past_paper").json()
    syllabus = _upload(client, course_url, "syllabus.md", b"# Scope\n\nTransform methods\n", "syllabus").json()
    lecture = _upload(client, course_url, "lecture.txt", b"Sampling\n\nA worked example with x = 4.").json()
    assert library.process_next()
    assert library.process_next()
    assert library.process_next()
    assert not library.process_next()
    assert client.get(f"{parent}/{scanned['id']}").json()["status"] == "needs_ocr"
    assert client.get(f"{parent}/{scanned['id']}/original").content.startswith(b"%PDF-")
    scan_pages = client.get(f"{parent}/{scanned['id']}/pages").json()
    assert [page["text"] for page in scan_pages] == ["", ""]
    assert client.post(f"{parent}/{scanned['id']}/ct-plans", json={}).status_code == 409
    assert client.post(f"{parent}/{syllabus['id']}/ct-plans", json={}).status_code == 409
    assert client.post(f"{parent}/{lecture['id']}/ct-plans", json={}).status_code == 201
    assert client.get(f"{parent}/{syllabus['id']}/pages").json() == [{
        "number": 1, "first_line": 1, "last_line": 3, "text": "# Scope\n\nTransform methods\n",
    }]
    original = client.get(f"{parent}/{syllabus['id']}/original")
    assert original.headers["content-type"] == "text/plain; charset=utf-8"
    assert original.headers["x-content-type-options"] == "nosniff"


def test_interrupted_extraction_can_be_reclaimed_and_published_once(workspace, monkeypatch):
    _, library, db_path, storage = workspace
    course = library.create_course("Course")
    upload = library.add_document(course.id, "lecture.txt", "lecture", b"Lecture\n\nFormula x = 1.")
    extract = library_module._extract
    monkeypatch.setattr(library_module.time, "time", lambda: 100)

    def interrupted(*args):
        raise KeyboardInterrupt

    monkeypatch.setattr(library_module, "_extract", interrupted)
    with pytest.raises(KeyboardInterrupt):
        library.process_next()
    assert library.get_document(course.id, upload.id).status == "processing"
    assert library.get_pages(course.id, upload.id) == []
    assert not library.process_next()

    restarted = CourseLibrary(db_path, storage)
    restarted.initialize()
    monkeypatch.setattr(library_module, "_extract", extract)
    monkeypatch.setattr(library_module.time, "time", lambda: 100 + library_module._LEASE_SECONDS)
    assert restarted.process_next()
    assert not library.process_next()
    assert restarted.get_document(course.id, upload.id).status == "ready"
    assert len(restarted.get_pages(course.id, upload.id)) == 1


def test_courses_and_files_are_owner_scoped(workspace):
    _, library, db_path, storage = workspace
    another_owner = CourseLibrary(db_path, storage, owner_id="second-owner")
    first = library.create_course("Private")
    second = another_owner.create_course("Private")
    content = b"Notes\n\nA formula x = 3."
    doc = library.add_document(first.id, "notes.md", "lecture", content)
    with pytest.raises(WorkspaceNotFound):
        another_owner.list_documents(first.id)
    with pytest.raises(WorkspaceNotFound):
        another_owner.get_document(first.id, doc.id)
    with pytest.raises(WorkspaceNotFound):
        another_owner.original_path(first.id, doc.id)
    with pytest.raises(WorkspaceNotFound):
        another_owner.add_document(first.id, "other.md", "lecture", b"Other")
    second_doc = another_owner.add_document(second.id, "notes.md", "lecture", content)
    assert library.list_courses() == [first]
    assert another_owner.list_courses() == [second]
    assert library.original_path(first.id, doc.id) != another_owner.original_path(second.id, second_doc.id)
    assert library.process_next()
    assert another_owner.get_document(second.id, second_doc.id).status == "queued"
    assert another_owner.process_next()


def test_invalid_uploads_and_failed_extraction_are_reported(workspace, monkeypatch):
    client, library, _, _ = workspace
    assert client.post("/api/courses", json={"name": "   "}).status_code == 422
    course = client.post("/api/courses", json={"name": "Course"}).json()
    course_url = f"/api/courses/{course['id']}"
    assert _upload(client, "/api/courses/unknown", "file.txt", b"notes").status_code == 404
    assert _upload(client, course_url, "file.docx", b"notes").status_code == 422
    assert _upload(client, course_url, "file.txt", b" ").status_code == 422
    assert _upload(client, course_url, "file.pdf", b"wrong type").status_code == 422
    assert _upload(client, course_url, "file.txt", b"notes", "unknown").status_code == 422
    monkeypatch.setattr(library_module, "MAX_UPLOAD_BYTES", 20)
    assert _upload(client, course_url, "file.txt", b"0" * 21).status_code == 422

    bad_pdf = _upload(client, course_url, "bad.pdf", b"%PDF-1.0\n").json()
    assert library.process_next()
    failed = client.get(f"{course_url}/documents/{bad_pdf['id']}").json()
    assert failed["status"] == "failed"
    assert failed["error"]
    assert failed["page_count"] is None
    assert not library.process_next()


def test_additive_library_tables_open_over_existing_ct_database(tmp_path):
    db_path = tmp_path / "legacy.db"
    repo = SqliteStudyRepository(db_path)
    synth = GroundedLocalSynthesizerAdapter()
    service = SlidePilotService(repo, synth)
    content, filename, syllabus = service.load_sample("adversarial_search_demo")
    plan = service.generate_plan(content, filename, syllabus)
    phase_id = plan.phases[0].id
    service.update_phase_progress(plan.id, phase_id, completed=True, confidence_rating=2)
    expected = service.export_plan(plan.id, "json")

    library = CourseLibrary(db_path, tmp_path / "files")
    client = TestClient(create_app(SqliteStudyRepository(db_path), synth, course_library=library))
    assert client.get("/api/courses").json() == []
    result = client.get(f"/api/plans/{plan.id}").json()
    assert result["phases"][0]["completed"]
    assert result["low_confidence_phase_ids"] == [phase_id]
    assert client.get(f"/api/plans/{plan.id}/export?format=json").text == expected[0]
