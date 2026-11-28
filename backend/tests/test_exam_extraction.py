"""Synthetic extraction fixtures and offline adapter checks."""

from pathlib import Path

from app.final_exam.adapters import ModelAssistant, OcrResult, ProviderFailure, Transcription, _tsv_text
from app.final_exam.evidence import EvidenceLoader
from app.final_exam.models import PageCorrection, PageEvidence, TopicCorrection
from app.final_exam.papers import extract_paper
from app.final_exam.storage import ExamStore
from app.final_exam.syllabus import extract_topics
from app.workspace.library import CourseLibrary
from pypdf import PdfWriter


def page(number: int, text: str, **kwargs) -> PageEvidence:
    return PageEvidence(number=number, text=text, method="embedded", **kwargs)


def test_hierarchical_syllabus_is_source_linked_and_editable():
    pages = [page(1, """# Syllabus
## Foundations
- Linear algebra (core)
- Signal theory
## Applications
### Filter design
- Discrete transform
Filter design requires Linear algebra.
Signal theory requires Unknown topic.
Linear algebra requires Filter design.
""")]
    topics, dependencies, warnings = extract_topics("s", pages)
    by_title = {topic.title: topic for topic in topics}
    assert by_title["Linear algebra"].parent_id == by_title["Foundations"].id
    assert by_title["Linear algebra"].emphasis == "core"
    assert by_title["Linear algebra"].concept == "mathematical"
    assert by_title["Signal theory"].concept == "theoretical"
    assert by_title["Filter design"].parent_id == by_title["Applications"].id
    assert by_title["Filter design"].concept == "practical"
    assert by_title["Discrete transform"].source.first_line == 7
    assert [(edge.topic_id, edge.prerequisite_id) for edge in dependencies] == [
        (by_title["Filter design"].id, by_title["Linear algebra"].id)
    ]
    assert {warning.code for warning in warnings} == {"prerequisite_unresolved", "prerequisite_cycle"}
    fixed = TopicCorrection(title="Applied filter design", parent_id=None, concept="practical", emphasis="core")
    amended, _, _ = extract_topics("s", pages, {by_title["Filter design"].id: fixed})
    assert next(topic for topic in amended if topic.id == by_title["Filter design"].id).title == "Applied filter design"


def test_multi_page_question_preserves_math_figure_sections_and_marks():
    pages = [
        page(1, """Course Code: EXM 210
Course Name: Signal Methods
Academic Year: 2024
Session: Spring
Duration: 2 hours 30 minutes
Total Marks: 30
Section A
Answer all questions.
1. Explain linear algebra. [10]
Section B
Answer any one question.
2. Signal responses
(a) Derive the output when x = 2.
Page 1 of 2"""),
        page(2, """Page 2 of 2
Use the graph in Figure 2 and solve x + 1 = 3. [8]
(b) Compare two discrete transforms. [12]
3. Compute y = 2 + 4. [20]
""", visual=True),
    ]
    paper, questions, notices = extract_paper("p", pages)
    assert not notices
    assert (paper.year, paper.session, paper.course_code, paper.course_name) == (2024, "Spring", "EXM 210", "Signal Methods")
    assert (paper.duration_minutes, paper.total_marks, paper.complete) == (150, 30, True)
    assert [item.rule.mode for item in paper.sections] == ["all", "choose"]
    assert paper.sections[1].rule.required == 1
    parts = {question.label: question for question in questions}
    assert {"2", "2.a", "2.b"} <= parts.keys()
    assert parts["2.a"].parent_id == parts["2"].id
    assert parts["2.a"].marks == 8 and parts["2.a"].marks_source.page == 2
    assert parts["2.a"].kind == "derivation"
    assert "solve x + 1 = 3" in parts["2.a"].text
    assert [ref.page for ref in parts["2.a"].sources] == [1, 2]
    assert parts["2.a"].visual_sources[0].page == 2
    assert parts["3"].modality == "numerical"


def test_missing_and_uncertain_evidence_are_excluded_and_marks_remain_unknown():
    pages = [page(1, """Read all instructions.
1. Compare two filters.
[10]
(8 marks)
Page 1 of 2
""", uncertain=True)]
    paper, questions, notices = extract_paper("p", pages)
    assert not paper.complete
    assert questions[0].marks is None
    assert {"pages_missing", "paper_page_uncertain", "paper_year_missing", "conflicting_marks"} <= {
        notice.code for notice in notices
    }


class Ocr:
    key = "synthetic-ocr"

    def __init__(self):
        self.calls = 0

    def read_page(self, path: Path, page_number: int) -> OcrResult:
        self.calls += 1
        assert page_number == 1 and path.is_file()
        return OcrResult(text="Academic Year: 2023\n1. Explain sampling. [5]", confidence=0.94)


def test_ocr_overlay_reuses_cache_and_keeps_original_pages(tmp_path):
    library = CourseLibrary(tmp_path / "data.db", tmp_path / "files")
    library.initialize()
    store = ExamStore(library)
    store.initialize()
    course = library.create_course("Synthetic scans")
    writer = PdfWriter()
    writer.add_blank_page(300, 400)
    writer.write(tmp_path / "scan.pdf")
    document = library.add_document(course.id, "scan.pdf", "past_paper", (tmp_path / "scan.pdf").read_bytes())
    assert library.process_next()
    ocr = Ocr()
    model = ModelAssistant(store, None, lambda: None)
    loader = EvidenceLoader(library, store, ocr, model, lambda: None, 5)
    for _ in range(2):
        evidence, warnings = loader.load(course.id, document, {})
        assert evidence.pages[0].method == "ocr"
        assert not warnings
    assert ocr.calls == 1
    assert library.get_pages(course.id, document.id)[0].text == ""
    edit = PageCorrection(document_id=document.id, page=1, text="Edited original transcription.")
    corrected, _ = loader.load(course.id, document, {(document.id, 1): edit})
    assert corrected.pages[0].method == "corrected"


class FakeModel:
    key = "synthetic-model"

    def __init__(self, responses):
        self.responses = iter(responses)
        self.calls = 0

    def complete(self, prompt, schema, pdf_page):
        self.calls += 1
        assert "Evidence (JSON)" in prompt and "properties" in schema
        result = next(self.responses)
        if isinstance(result, Exception):
            raise result
        return result


def test_structured_provider_retries_caches_and_respects_quota(tmp_path):
    library = CourseLibrary(tmp_path / "data.db", tmp_path / "files")
    library.initialize()
    store = ExamStore(library)
    store.initialize()
    good = '{"text":"Example.","uncertain":false,"visual":false}'
    adapter = FakeModel(["invalid", good, ProviderFailure(quota=True)])
    model = ModelAssistant(store, adapter, lambda: None)
    assert model.infer("transcribe", {"page": 1}, Transcription).text == "Example."
    assert model.infer("transcribe", {"page": 1}, Transcription).text == "Example."
    assert adapter.calls == 2
    assert model.infer("transcribe", {"page": 2}, Transcription) is None
    assert model.infer("transcribe", {"page": 3}, Transcription) is None
    assert adapter.calls == 3
    assert len(model.warnings) == 2


def test_tesseract_layout_parser_preserves_lines():
    table = "block_num\tpar_num\tline_num\tconf\ttext\n1\t1\t1\t92.5\tFilter\n1\t1\t1\t87.5\tdesign\n1\t1\t2\t90\tDiagram\n"
    assert _tsv_text(table) == OcrResult(text="Filter design\nDiagram", confidence=0.90)
    assert _tsv_text("text\tconf\nnope\tinvalid\n") is None


def raster_pdf(path: Path, pixels: bytes, width: int, height: int) -> None:
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, NumberObject

    writer = PdfWriter()
    page = writer.add_blank_page(612, 792)
    image = DecodedStreamObject()
    image.set_data(pixels)
    image.update({
        NameObject("/Type"): NameObject("/XObject"), NameObject("/Subtype"): NameObject("/Image"),
        NameObject("/Width"): NumberObject(width), NameObject("/Height"): NumberObject(height),
        NameObject("/ColorSpace"): NameObject("/DeviceGray"), NameObject("/BitsPerComponent"): NumberObject(8),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/XObject"): DictionaryObject({NameObject("/Scan"): writer._add_object(image)}),
    })
    stream = DecodedStreamObject()
    stream.set_data(b"q 612 0 0 792 0 0 cm /Scan Do Q")
    page[NameObject("/Contents")] = writer._add_object(stream)
    writer.write(path)


def test_raster_paper_uses_validated_visual_fallback_when_ocr_fails(tmp_path):
    library = CourseLibrary(tmp_path / "data.db", tmp_path / "files")
    library.initialize()
    store = ExamStore(library)
    store.initialize()
    course = library.create_course("Synthetic scans")
    path = tmp_path / "scan.pdf"
    raster_pdf(path, bytes(range(256)) * 4, 32, 32)
    document = library.add_document(course.id, "scan.pdf", "past_paper", path.read_bytes())
    assert library.process_next()
    assert library.get_document(course.id, document.id).status == "needs_ocr"

    class MissingOcr:
        key = "synthetic-unreadable"
        def read_page(self, path, number):
            return None

    class Vision(FakeModel):
        def complete(self, prompt, schema, pdf_page):
            assert pdf_page and pdf_page.startswith(b"%PDF-")
            return super().complete(prompt, schema, pdf_page)

    response = Transcription(
        text="Year: 2024\n1. Derive x = 1 using Figure 2. [5]", uncertain=False, visual=True,
    ).model_dump_json()
    provider = Vision([response])
    model = ModelAssistant(store, provider, lambda: None)
    loader = EvidenceLoader(library, store, MissingOcr(), model, lambda: None, 5)
    evidence, notices = loader.load(course.id, document, {})
    assert not notices
    assert evidence.pages[0].method == "vision" and evidence.pages[0].visual
    paper, questions, _ = extract_paper(document.id, evidence.pages)
    assert paper.year == 2024
    assert questions[0].marks == 5 and questions[0].visual_sources[0].page == 1
    assert library.get_pages(course.id, document.id)[0].text == ""


def test_formula_index_is_preserved_and_not_interpreted_as_marks():
    result, questions, _ = extract_paper("p", [page(1, "Year: 2024\n1. Evaluate x[4]\n2. Find x[5]. [10]")])
    assert result.year == 2024
    assert questions[0].text == "Evaluate x[4]" and questions[0].marks is None
    assert questions[1].text == "Find x[5]." and questions[1].marks == 10
