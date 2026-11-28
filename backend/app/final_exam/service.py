"""Coordinate source processing and publish a snapshot for the workspace and later planners."""

from collections import Counter
from collections.abc import Callable
import json
import logging
import re

from pydantic import Field, ValidationError

from app.final_exam.adapters import LocalOcr, ModelAssistant, OcrProvider, SemanticProvider, Transcription, limit, pdf_page
from app.final_exam.evidence import Evidence, EvidenceLoader
from app.final_exam.history import history, reconcile
from app.final_exam.mapping import build_families, map_materials, map_questions
from app.final_exam.models import (
    AnalysisRequest, AnalysisResult, Corrections, ExamHistory, Notice, PageStatus, Paper, PracticeInsight, Question,
    QuestionKind, Record, RunSummary, Source, Topic, TopicAssessment,
)
from app.final_exam.papers import extract_paper
from app.final_exam.scoring import assess_topics
from app.final_exam.storage import ExamStore, LeaseExpired
from app.final_exam.syllabus import concept_kind, extract_topics, material_prerequisites
from app.final_exam.text import Line, normalized, phrase_in, source, stable_id
from app.workspace.library import CourseDocument, CourseLibrary, DocumentUnavailable

_LOG = logging.getLogger(__name__)
_MAX_DOCUMENTS = 60
_MAX_PAGES = 1600
_MAX_TEXT = 6_000_000


class AnalysisLimit(ValueError):
    pass


class PaperExtraction(Record):
    paper: Paper
    questions: list[Question]
    notices: list[Notice]


class TopicProposal(Record):
    title: str = Field(min_length=2, max_length=180)
    anchor: str = Field(min_length=3, max_length=300)
    line: int = Field(ge=1)
    parent: int | None = Field(ge=0)


class SyllabusProposal(Record):
    topics: list[TopicProposal] = Field(min_length=1, max_length=80)


class QuestionInterpretation(Record):
    kind: QuestionKind
    anchor: str = Field(min_length=3, max_length=240)


class PreparationHint(Record):
    topic_id: str
    question_id: str
    rationale: str = Field(pattern=r"^(derive|compare|solve|explain|define)$")


def _token_counts(text: str) -> Counter[str]:
    return Counter(normalized(text).split())


def _validated_reflow(native: str, proposed: str) -> bool:
    # Changing ordering and whitespace may recover a two-column layout. Never
    # accept a model rewrite of existing wording, quantities or math symbols.
    symbols = r"[=+×*/÷^∑∫√≤≥<>−]"
    return (_token_counts(native) == _token_counts(proposed)
            and Counter(re.findall(symbols, native)) == Counter(re.findall(symbols, proposed)))


class FinalExamService:
    def __init__(self, library: CourseLibrary) -> None:
        self.library = library
        self.store = ExamStore(library)

    def initialize(self) -> None:
        self.store.initialize()

    def begin(self, course_id: str, request: AnalysisRequest) -> RunSummary:
        documents = self.library.list_documents(course_id)
        if len(documents) > _MAX_DOCUMENTS:
            raise ValueError(f"A Final Exam analysis can include up to {_MAX_DOCUMENTS} documents.")
        syllabuses = {document.id for document in documents if document.role == "syllabus"}
        syllabus_id = request.syllabus_document_id
        if not syllabus_id and len(syllabuses) == 1:
            syllabus_id = next(iter(syllabuses))
        if not syllabus_id or syllabus_id not in syllabuses:
            raise ValueError("Choose a current syllabus from this course.")
        previous = next((run for run in self.store.list_runs(course_id)
                         if run.status == "ready" and run.syllabus_document_id == syllabus_id), None)
        edits = Corrections()
        if previous:
            prior_run = self.store.get_run(course_id, previous.id)
            edits = Corrections.model_validate_json(prior_run["corrections_json"])
        return self.store.begin(
            course_id, [document.id for document in documents],
            request.model_copy(update={"syllabus_document_id": syllabus_id}), edits,
            previous.id if previous else None,
        )

    def result(self, course_id: str, run_id: str) -> AnalysisResult:
        row = self.store.get_run(course_id, run_id)
        if row["status"] != "ready":
            raise DocumentUnavailable("The analysis result is not ready.")
        return AnalysisResult.model_validate_json(row["result_json"])

    def revise(self, course_id: str, run_id: str, corrections: Corrections) -> RunSummary:
        row = self.store.get_run(course_id, run_id)
        result = self.result(course_id, run_id)
        originals = Corrections.model_validate_json(row["corrections_json"])
        request = AnalysisRequest.model_validate_json(row["request_json"])
        document_ids = json.loads(row["documents_json"])
        all_topics = {topic.id: topic.parent_id for topic in result.topics}
        all_questions = {question.id for question in result.questions}
        if not set(corrections.topics) <= all_topics.keys() or not set(corrections.questions) <= all_questions:
            raise ValueError("Each correction must refer to an item in this analysis.")
        for topic_id, edit in corrections.topics.items():
            if edit.parent_id and edit.parent_id not in all_topics:
                raise ValueError("The parent must be a current syllabus topic.")
            all_topics[topic_id] = edit.parent_id
        for identifier in all_topics:
            seen = set()
            ancestor = identifier
            while ancestor:
                if ancestor in seen:
                    raise ValueError("A corrected topic hierarchy cannot contain a cycle.")
                seen.add(ancestor)
                ancestor = all_topics[ancestor]
        for edit in corrections.questions.values():
            if not set(edit.topic_ids) <= all_topics.keys() or bool(edit.topic_ids) != (edit.relevance == "current"):
                raise ValueError("Current questions must have valid topic links, and outside or uncertain questions must have none.")
        valid_pages = {(page.document_id, page.page) for page in result.page_evidence}
        for edited_page in corrections.pages:
            if (edited_page.document_id, edited_page.page) not in valid_pages:
                raise ValueError("Each page correction must refer to a physical page in this analysis.")
        pages = {(page.document_id, page.page): page for page in [*originals.pages, *corrections.pages]}
        merged = Corrections(
            topics=originals.topics | corrections.topics, questions=originals.questions | corrections.questions,
            pages=list(pages.values()),
        )
        return self.store.begin(course_id, document_ids, request, merged, run_id)

    def process_next(self, ocr: OcrProvider | None = None, provider: SemanticProvider | None = None) -> bool:
        row = self.store.claim()
        if row is None:
            return False
        try:
            course_id = row["course_id"]
            documents = [self.library.get_document(course_id, identifier) for identifier in json.loads(row["documents_json"])]
            if sum(document.page_count or 0 for document in documents) > _MAX_PAGES:
                self.store.finish(row, None, f"This analysis exceeds the {_MAX_PAGES}-page pilot limit.")
                return True
            request = AnalysisRequest.model_validate_json(row["request_json"])
            corrections = Corrections.model_validate_json(row["corrections_json"])
            heartbeat = lambda: self.store.renew(row)
            model = ModelAssistant(self.store, provider, heartbeat)
            loader = EvidenceLoader(self.library, self.store, ocr or LocalOcr(), model, heartbeat,
                                    limit("SLIDEPILOT_OCR_PAGES", 60, 200))
            result = self._analyze(course_id, documents, request, corrections, loader, model)
            self.store.finish(row, result)
        except LeaseExpired:
            pass
        except AnalysisLimit as exc:
            self.store.finish(row, None, str(exc))
        except Exception as exc:
            _LOG.error("Final Exam processing failed for run %s (%s).", row["id"], type(exc).__name__)
            self.store.finish(row, None, "Analysis could not be completed. Check the documents and retry.")
        return True

    def _analyze(
        self, course_id: str, documents: list[CourseDocument], request: AnalysisRequest,
        corrections: Corrections, loader: EvidenceLoader, model: ModelAssistant,
    ) -> AnalysisResult:
        notices: list[Notice] = []
        evidence: dict[str, Evidence] = {}
        pages = {(edit.document_id, edit.page): edit for edit in corrections.pages}
        ordered = sorted(documents, key=lambda doc: (doc.id != request.syllabus_document_id, doc.role != "past_paper", doc.id))
        extracted_chars = 0
        for document in ordered:
            item, warnings = loader.load(course_id, document, pages)
            extracted_chars += sum(len(page.text) for page in item.pages)
            if extracted_chars > _MAX_TEXT:
                raise AnalysisLimit("This analysis exceeds the six-million-character pilot limit. Use a smaller course pack.")
            evidence[document.id] = item
            notices.extend(warnings)
        syllabus = evidence[request.syllabus_document_id]
        topics, prerequisites, syllabus_notices = extract_topics(syllabus.document.id, syllabus.pages, corrections.topics)
        if model.provider and (not topics or any(warning.code == "syllabus_line_unclear" for warning in syllabus_notices)):
            proposed = _recover_syllabus(syllabus, model)
            if proposed:
                by_title = {normalized(topic.title) for topic in topics}
                additions = [topic for topic in proposed if normalized(topic.title) not in by_title]
                valid_parents = {topic.id for topic in [*topics, *additions]}
                topics.extend(topic.model_copy(update={"parent_id": None}) if topic.parent_id not in valid_parents else topic
                              for topic in additions)
                syllabus_notices = [warning for warning in syllabus_notices if warning.code != "syllabus_empty"]
                for topic in topics:
                    if edit := corrections.topics.get(topic.id):
                        topic.title, topic.concept, topic.parent_id, topic.emphasis = edit.title, edit.concept, edit.parent_id, edit.emphasis
        if len(topics) > 300:
            raise AnalysisLimit("The syllabus exceeds the 300-topic pilot limit. Upload a more focused current syllabus.")
        notices.extend(syllabus_notices)
        historical = [
            topic for item in evidence.values()
            if item.document.role == "syllabus" and item.document.id != syllabus.document.id
            for topic in extract_topics(item.document.id, item.pages)[0]
        ]
        materials = [item for item in evidence.values() if item.document.role in ("lecture", "supporting_material")]
        for item in materials:
            prerequisites, warnings = material_prerequisites(item.document.id, item.pages, topics, prerequisites)
            notices.extend(warnings)
        papers: list[Paper] = []
        questions: list[Question] = []
        for item in evidence.values():
            if item.document.role == "past_paper":
                extracted = self._paper(item, loader.heartbeat, model)
                papers.append(extracted.paper)
                questions.extend(extracted.questions)
                notices.extend(extracted.notices)
        if len(questions) > 3500:
            raise AnalysisLimit("This course exceeds the 3,500-question pilot limit. Use a smaller paper collection.")
        map_questions(questions, topics, historical, model)
        _apply_question_corrections(questions, corrections, topics, model, notices)
        code = _course_code(syllabus)
        ledgers = reconcile(papers, questions, code, notices)
        families = build_families(papers, questions, model)
        material_matches, outside = map_materials(materials, topics, historical, model)
        observations = history(ledgers, topics, families)
        assessments = assess_topics(
            topics, prerequisites, material_matches, observations, request.preparation, request.scoring,
            any(not item.pages or any(page.uncertain for page in item.pages) for item in materials),
        )
        insight = _practice_hint(topics, assessments, questions, papers, observations, model)
        notices.extend(Notice(code="provider_notice", message=message) for message in sorted(model.warnings))
        if not papers:
            notices.append(Notice(code="no_history", message="No past papers were supplied. Syllabus coverage and academic importance are still available."))
        for question in questions:
            if question.relevance == "uncertain" and question.marks is not None and question.marks >= 10:
                notices.append(Notice(code="question_mapping_uncertain", message="A higher-mark item has no confirmed syllabus mapping.", sources=question.sources, target=question.id))
        return AnalysisResult(
            semantic_provider=model.provider.key if model.provider else None,
            syllabus_document_id=syllabus.document.id, syllabus_title=syllabus.document.filename,
            topics=topics, prerequisites=prerequisites, topic_assessments=assessments, outside_material=outside,
            papers=papers, questions=questions, families=families, history=observations, notices=notices,
            scoring=request.scoring, preparation=request.preparation, insight=insight,
            page_evidence=[PageStatus(document_id=item.document.id, page=page.number, method=page.method,
                                      uncertain=page.uncertain, visual=page.visual)
                           for item in evidence.values() for page in item.pages],
        )

    def _paper(self, evidence: Evidence, heartbeat: Callable[[], None], model: ModelAssistant) -> PaperExtraction:
        heartbeat()
        key = stable_id("paper-extraction-v2", evidence.document.id, *(page.model_dump_json() for page in evidence.pages))
        extracted = None
        if cached := self.store.cached(key):
            try:
                extracted = PaperExtraction.model_validate_json(cached)
            except ValidationError:
                pass
        if extracted is None:
            paper, questions, notices = extract_paper(evidence.document.id, evidence.pages)
            extracted = PaperExtraction(paper=paper, questions=questions, notices=notices)
            self.store.cache(key, extracted.model_dump_json())
        if model.provider and evidence.path and evidence.pages and (
            not extracted.questions or any(notice.code == "duplicate_question_number" for notice in extracted.notices)
        ):
            repaired = _reflow_paper(evidence, model)
            if repaired and len(repaired.questions) >= len(extracted.questions):
                return repaired
        return extracted


def _course_code(evidence: Evidence) -> str | None:
    pattern = re.compile(r"\b(?:course|subject)\s+(?:code|no\.?|number)\s*[:–-]?\s*([A-Z]{1,12}[ -]?\d[\w-]{1,14})\b", re.I)
    for page in evidence.pages:
        if match := pattern.search(page.text):
            return match[1]
    return None


def _recover_syllabus(evidence: Evidence, model: ModelAssistant) -> list[Topic]:
    result: list[Topic] = []
    ids: set[str] = set()
    for page in evidence.pages[:6]:
        candidates = page.text.splitlines()[:100]
        if not candidates or page.uncertain:
            continue
        proposal = model.infer(
            "Extract explicit syllabus topics and subtopics. For each use a title literally in its source line, "
            "an exact anchor, a one-based source line number, and a zero-based index of an earlier parent or null.",
            {"lines": dict(enumerate(candidates, 1))}, SyllabusProposal,
            accept=lambda item: all(
                1 <= entry.line <= len(candidates)
                and phrase_in(normalized(entry.anchor), normalized(candidates[entry.line - 1]))
                and phrase_in(normalized(entry.title), normalized(entry.anchor))
                and (entry.parent is None or entry.parent < index)
                for index, entry in enumerate(item.topics)
            ),
        )
        if proposal:
            page_ids = []
            for entry in proposal.topics:
                parent_id = page_ids[entry.parent] if entry.parent is not None else None
                identifier = stable_id("topic", parent_id or "", normalized(entry.title))
                page_ids.append(identifier)
                if identifier not in ids:
                    result.append(Topic(
                        id=identifier, title=entry.title, parent_id=parent_id, concept=concept_kind(entry.title),
                        source=source(evidence.document.id, Line(page.number, entry.line, candidates[entry.line - 1])),
                    ))
                    ids.add(identifier)
    return result


def _reflow_paper(evidence: Evidence, model: ModelAssistant) -> PaperExtraction | None:
    pages = list(evidence.pages)
    updated = False
    for index, page in enumerate(pages[:3]):
        if page.method != "embedded" or not page.text or not (single := pdf_page(evidence.path, page.number)):
            continue
        reflow = model.infer(
            "Reorder the supplied native lines into question and mark reading order from this same page. "
            "Preserve every word, operator and quantity. Do not paraphrase or add content.",
            {"native_text": page.text[:12000]}, Transcription, pdf_page=single,
            accept=lambda response: not response.uncertain and _validated_reflow(page.text, response.text),
        )
        if reflow:
            # Physical page is still exact. Reflowed lines are transcription locators.
            pages[index] = page.model_copy(update={"text": reflow.text})
            updated = True
    if not updated:
        return None
    paper, questions, notices = extract_paper(evidence.document.id, pages)
    return PaperExtraction(paper=paper, questions=questions, notices=notices)


def _apply_question_corrections(
    questions: list[Question], edits: Corrections, topics: list[Topic], model: ModelAssistant, notices: list[Notice],
) -> None:
    valid = {topic.id for topic in topics}
    corrected = set()
    for question in questions:
        if edit := edits.questions.get(question.id):
            if question.marks != edit.marks:
                question.marks = edit.marks
                question.marks_source = None
            question.topic_ids = list(dict.fromkeys(identifier for identifier in edit.topic_ids if identifier in valid))
            question.relevance = "uncertain" if not question.topic_ids and edit.relevance == "current" else edit.relevance
            question.mapping_method = "corrected"
            corrected.add(question.id)
        if model.provider and question.kind == "other" and len(question.text) > 35:
            result = model.infer(
                "Classify the wording by question type. Quote an exact supporting anchor.",
                {"question": question.text[:2200]}, QuestionInterpretation,
                accept=lambda item: phrase_in(normalized(item.anchor), normalized(question.text)),
            )
            if result:
                question.kind = result.kind
                if result.kind == "numerical":
                    question.modality = "numerical"
                elif result.kind in ("theory", "definition", "comparison"):
                    question.modality = "theory"
    notices[:] = [notice for notice in notices if notice.code != "conflicting_marks" or notice.target not in corrected]


def _practice_hint(
    topics: list[Topic], assessments: list[TopicAssessment], questions: list[Question],
    papers: list[Paper], history: ExamHistory, model: ModelAssistant,
) -> PracticeInsight | None:
    if not model.provider or not history.frequency_papers:
        return None
    names = {topic.id: topic.title for topic in topics}
    focus = {row.topic_id: names[row.topic_id] for row in assessments[:5]}
    eligible = {paper.id: paper for paper in papers if paper.frequency_eligible}
    candidates = {question.id: question for question in questions
                  if question.paper_id in eligible and set(question.topic_ids) & focus.keys()}
    offered = dict(list(candidates.items())[:14])
    if not offered:
        return None
    suggestion = model.infer(
        "Recommend one preparation action supported by one of the given historical questions and a matching syllabus topic.",
        {"topics": focus, "questions": {key: {"text": q.text[:280], "topic_ids": q.topic_ids}
                                         for key, q in offered.items()}}, PreparationHint,
        accept=lambda item: item.question_id in offered and item.topic_id in focus
        and item.topic_id in offered[item.question_id].topic_ids,
    )
    if not suggestion:
        return None
    question = offered[suggestion.question_id]
    return PracticeInsight(
        text=f"For {focus[suggestion.topic_id]}, practice how to {suggestion.rationale} using question {question.label} from {eligible[question.paper_id].year}.",
        question_id=question.id, topic_id=suggestion.topic_id, sources=question.sources,
    )
