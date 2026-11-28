"""FastAPI routes for examination blueprints, practice sets, mock generation, simulation, and review."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.simulation.models import (
    BlueprintAdjustmentRequest,
    ExamBlueprint,
    ExamSummary,
    GeneratedExam,
    MockRequest,
    PracticeRequest,
    ReviewSubmitRequest,
    SessionSummary,
    SessionUpdateRequest,
    SimulationSession,
    StartSessionRequest,
)
from app.simulation.service import SimulationService
from app.workspace.library import DocumentUnavailable

router = APIRouter(prefix="/api/courses/{course_id}/simulations", tags=["Examination Simulation"])


def _service(request: Request) -> SimulationService:
    return request.app.state.simulation


Service = Annotated[SimulationService, Depends(_service)]


@router.get("/blueprint")
def get_blueprint(course_id: str, service: Service, analysis_id: str = Query()) -> ExamBlueprint:
    try:
        return service.get_blueprint(course_id, analysis_id)
    except DocumentUnavailable:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.put("/blueprint")
def adjust_blueprint(course_id: str, payload: BlueprintAdjustmentRequest, service: Service) -> ExamBlueprint:
    try:
        return service.adjust_blueprint(course_id, payload)
    except DocumentUnavailable:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/practice")
def create_practice(course_id: str, payload: PracticeRequest, service: Service) -> GeneratedExam:
    try:
        return service.create_practice(course_id, payload)
    except DocumentUnavailable:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/mocks")
def create_mock(course_id: str, payload: MockRequest, service: Service) -> GeneratedExam:
    try:
        return service.create_mock(course_id, payload)
    except DocumentUnavailable:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/exams")
def list_exams(course_id: str, service: Service) -> list[ExamSummary]:
    return service.list_exams(course_id)


@router.get("/exams/{exam_id}")
def get_exam(course_id: str, exam_id: str, service: Service) -> GeneratedExam:
    return service.get_exam(course_id, exam_id)


@router.get("/sessions")
def list_sessions(course_id: str, service: Service) -> list[SessionSummary]:
    return service.list_sessions(course_id)


@router.post("/sessions")
def start_session(course_id: str, payload: StartSessionRequest, service: Service) -> SimulationSession:
    return service.start_session(course_id, payload.exam_id)


@router.get("/sessions/{session_id}")
def get_session(course_id: str, session_id: str, service: Service) -> SimulationSession:
    return service.get_session(course_id, session_id)


@router.patch("/sessions/{session_id}")
def update_session(
    course_id: str, session_id: str, payload: SessionUpdateRequest, service: Service,
) -> SimulationSession:
    try:
        return service.update_session(course_id, session_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/sessions/{session_id}/review")
def submit_review(
    course_id: str, session_id: str, payload: ReviewSubmitRequest, service: Service,
) -> SimulationSession:
    try:
        return service.submit_review(course_id, session_id, payload)
    except DocumentUnavailable:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
