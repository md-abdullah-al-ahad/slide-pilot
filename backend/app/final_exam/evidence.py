"""Build an evidence view without overwriting Phase 1 extraction or originals."""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
import re

from pydantic import ValidationError

from app.final_exam.adapters import ModelAssistant, OcrProvider, OcrResult, Transcription, inspect_pdf, pdf_page
from app.final_exam.models import Notice, PageEvidence, PageCorrection, Source
from app.final_exam.storage import ExamStore
from app.final_exam.text import stable_id
from app.workspace.library import CourseDocument, CourseLibrary, DocumentPage, WorkspaceNotFound


@dataclass(frozen=True)
class Evidence:
    document: CourseDocument
    pages: list[PageEvidence]
    path: Path | None


class EvidenceLoader:
    def __init__(
        self, library: CourseLibrary, store: ExamStore, ocr: OcrProvider,
        model: ModelAssistant, heartbeat: Callable[[], None], ocr_page_limit: int,
    ) -> None:
        self.library, self.store, self.ocr, self.model = library, store, ocr, model
        self.heartbeat = heartbeat
        self.remaining_ocr = ocr_page_limit

    def load(
        self, course_id: str, document: CourseDocument, corrections: dict[tuple[str, int], PageCorrection],
    ) -> tuple[Evidence, list[Notice]]:
        self.heartbeat()
        notices: list[Notice] = []
        original = None
        if document.format == "pdf":
            try:
                original = self.library.original_path(course_id, document.id)
            except WorkspaceNotFound:
                notices.append(Notice(code="original_missing", message=f"The original of {document.filename} is unavailable."))
        images = inspect_pdf(original) if original else set()
        library_pages = self.library.get_pages(course_id, document.id)
        pages: list[PageEvidence] = []
        for page in library_pages:
            edit = corrections.get((document.id, page.number))
            evidence = self._page(page, original, page.number in images, edit)
            if evidence.uncertain:
                notices.append(Notice(
                    code="page_uncertain", message=f"{document.filename}, page {page.number} has unreadable, incomplete or uncertain text. Inspect the original or provide a corrected transcription.",
                    sources=[Source(document_id=document.id, page=page.number)], target=document.id,
                ))
            if evidence.method == "ocr" and re.search(r"\b(?:equation|figure|diagram|derive|table)\b|[=∑√∫]", evidence.text, re.I):
                notices.append(Notice(
                    code="ocr_visual_review", message=f"Check formulas, figures and tables on page {page.number} of {document.filename} against the original.",
                    sources=[Source(document_id=document.id, page=page.number)], target=document.id,
                ))
            pages.append(evidence)
        if not pages:
            notices.append(Notice(
                code="document_unavailable", message=f"Evidence is unavailable for {document.filename}.",
                sources=[Source(document_id=document.id, page=1)] if original else [],
            ))
        return Evidence(document, pages, original), notices

    def _page(
        self, page: DocumentPage, original: Path | None, visual: bool, edit: PageCorrection | None,
    ) -> PageEvidence:
        number = page.number
        if edit:
            return PageEvidence(number=number, text=edit.text, method="corrected", visual=visual)
        text = page.text.strip()
        truncated = len(page.text) > 150000
        unreadable = bool(re.search(r"�|\(cid:\d+\)", text))
        sparse_image = visual and len(re.findall(r"\b\w{2,}\b", text)) < 14
        if text and not unreadable and not sparse_image:
            return PageEvidence(number=number, text=page.text[:150000], method="embedded", uncertain=truncated, visual=visual)
        if original:
            key = stable_id("ocr", self.ocr.key, original.name, str(number))
            result = None
            if raw := self.store.cached(key):
                try:
                    result = OcrResult.model_validate_json(raw)
                except ValidationError:
                    pass
            if result is None and self.remaining_ocr > 0:
                self.remaining_ocr -= 1
                self.heartbeat()
                result = self.ocr.read_page(original, number)
                if result and result.text.strip():
                    self.store.cache(key, result.model_dump_json())
            # High confidence OCR is sufficient for ordinary text. Mathematical and
            # figure-dependent scans benefit from a visual pass when opted in.
            technical = result and bool(re.search(r"\b(?:equation|figure|diagram|derive|table)\b|[=∑√∫]", result.text, re.I))
            if result and result.confidence >= 0.82 and not technical:
                return PageEvidence(number=number, text=result.text, method="ocr", visual=visual)
            if self.model.provider and (single := pdf_page(original, number)):
                candidate = self.model.infer(
                    "Transcribe only this physical page in reading order. Keep original numbering, marks and formulas. "
                    "Use [illegible] for unresolved symbols. Set visual if a figure or table is relevant.",
                    {"physical_page": number, "local_text": (result.text if result else text)[:5000]},
                    Transcription, pdf_page=single,
                    accept=lambda response: bool(response.text.strip()),
                )
                if candidate:
                    return PageEvidence(number=number, text=candidate.text, method="vision", visual=candidate.visual,
                                        uncertain=candidate.uncertain or "[illegible]" in candidate.text.casefold())
            if result and result.text.strip():
                return PageEvidence(number=number, text=result.text, method="ocr", visual=visual,
                                    uncertain=result.confidence < 0.82)
        return PageEvidence(number=number, text=page.text[:150000], method="unreadable", visual=visual, uncertain=True)
