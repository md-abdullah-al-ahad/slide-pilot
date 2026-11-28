"""Course library routes. The existing CT API remains independently registered."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StringConstraints

from app.api.routes import to_plan_response
from app.api.schemas import StudyPlanResponseSchema
from app.ingestion.adapters import MAX_UPLOAD_BYTES
from app.workspace.library import Course, CourseDocument, CourseLibrary, DocumentPage, DocumentRole

router = APIRouter(prefix="/api/courses", tags=["Course Library"])


def _get_library(request: Request) -> CourseLibrary:
    return request.app.state.course_library


Library = Annotated[CourseLibrary, Depends(_get_library)]


class NewCourse(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class CourseCtPlanRequest(BaseModel):
    syllabus_text: str = ""
    available_minutes: int = Field(default=60, ge=15, le=360)
    study_mode: str = "ct_prep"
    retrieval_strategy: str = "bm25"


@router.get("")
def list_courses(library: Library) -> list[Course]:
    return library.list_courses()


@router.post("", status_code=201)
def create_course(payload: NewCourse, library: Library) -> Course:
    return library.create_course(payload.name)


@router.get("/{course_id}/documents")
def list_documents(course_id: str, library: Library) -> list[CourseDocument]:
    return library.list_documents(course_id)


@router.post("/{course_id}/documents", status_code=202)
def upload_document(
    course_id: str,
    library: Library,
    file: Annotated[UploadFile, File()],
    role: Annotated[DocumentRole, Form()],
) -> CourseDocument:
    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    try:
        return library.add_document(course_id, file.filename or "", role, content)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/{course_id}/documents/{document_id}")
def get_document(course_id: str, document_id: str, library: Library) -> CourseDocument:
    return library.get_document(course_id, document_id)


@router.get("/{course_id}/documents/{document_id}/pages")
def get_document_pages(course_id: str, document_id: str, library: Library) -> list[DocumentPage]:
    return library.get_pages(course_id, document_id)


@router.get("/{course_id}/documents/{document_id}/original", response_class=FileResponse)
def get_original(course_id: str, document_id: str, library: Library) -> FileResponse:
    document = library.get_document(course_id, document_id)
    media_type = "application/pdf" if document.format == "pdf" else "text/plain; charset=utf-8"
    return FileResponse(
        library.original_path(course_id, document_id),
        media_type=media_type,
        filename=document.filename,
        content_disposition_type="inline",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.post("/{course_id}/documents/{document_id}/ct-plans", status_code=201)
def create_ct_plan(
    course_id: str,
    document_id: str,
    payload: CourseCtPlanRequest,
    request: Request,
    library: Library,
) -> StudyPlanResponseSchema:
    deck = library.ct_deck(course_id, document_id)
    try:
        plan = request.app.state.service.generate_from_deck(deck, **payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return to_plan_response(plan)
