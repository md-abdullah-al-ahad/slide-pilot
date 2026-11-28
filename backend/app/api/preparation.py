"""Preparation roadmap and progress API, independent from analysis jobs."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response

from app.preparation.models import AttemptInput, RevisionSummary, RoadmapRequest, RoadmapView, TaskUpdate, TopicUpdate
from app.preparation.service import RoadmapService
from app.reporting.roadmap_export import export_roadmap
from app.workspace.library import DocumentUnavailable

router = APIRouter(prefix="/api/courses/{course_id}/roadmaps", tags=["Study Roadmap"])


def _service(request: Request) -> RoadmapService:
    return request.app.state.roadmaps


Service = Annotated[RoadmapService, Depends(_service)]


@router.get("")
def revisions(course_id: str, service: Service) -> list[RevisionSummary]:
    return service.store.list_revisions(course_id)


@router.post("")
def create_roadmap(course_id: str, data: RoadmapRequest, service: Service) -> RoadmapView:
    try:
        return service.generate(course_id, data)
    except DocumentUnavailable:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/{revision_id}")
def get_roadmap(course_id: str, revision_id: str, service: Service) -> RoadmapView:
    return service.view(course_id, revision_id)


@router.patch("/{revision_id}/tasks/{task_id}")
def update_task(course_id: str, revision_id: str, task_id: str, data: TaskUpdate, service: Service) -> RoadmapView:
    return service.update_task(course_id, revision_id, task_id, data)


@router.patch("/{revision_id}/topics/{topic_id}")
def update_topic(course_id: str, revision_id: str, topic_id: str, data: TopicUpdate, service: Service) -> RoadmapView:
    return service.update_topic(course_id, revision_id, topic_id, data)


@router.post("/{revision_id}/attempts")
def log_attempt(course_id: str, revision_id: str, data: AttemptInput, service: Service) -> RoadmapView:
    return service.record_attempt(course_id, revision_id, data)


@router.get("/{revision_id}/export")
def download(
    course_id: str, revision_id: str, request: Request, service: Service,
    format: Literal["markdown", "md", "json", "ics"] = "markdown",
) -> Response:
    view = service.view(course_id, revision_id)
    documents = {document.id: (document.filename, document.format)
                 for document in service.exams.library.list_documents(course_id)}
    content, media, extension = export_roadmap(format, view, str(request.base_url).rstrip("/"), course_id, documents)
    return Response(content, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="study-roadmap-r{view.revision.number}.{extension}"'})
