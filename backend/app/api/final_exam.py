"""Final Exam analysis lifecycle and source-linked question bank."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.final_exam.bank import BankFilters, search_bank
from app.final_exam.models import AnalysisRequest, AnalysisResult, Corrections, QuestionBank, RunSummary
from app.final_exam.service import FinalExamService
from app.workspace.library import DocumentUnavailable

router = APIRouter(prefix="/api/courses/{course_id}/analyses", tags=["Final Exam Preparation"])


def _service(request: Request) -> FinalExamService:
    return request.app.state.final_exam


Service = Annotated[FinalExamService, Depends(_service)]


@router.get("")
def list_analyses(course_id: str, service: Service) -> list[RunSummary]:
    return service.store.list_runs(course_id)


@router.post("", status_code=202)
def start_analysis(course_id: str, payload: AnalysisRequest, service: Service) -> RunSummary:
    try:
        return service.begin(course_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/{analysis_id}")
def analysis_status(course_id: str, analysis_id: str, service: Service) -> RunSummary:
    return service.store.summary(service.store.get_run(course_id, analysis_id))


@router.get("/{analysis_id}/result")
def read_analysis(course_id: str, analysis_id: str, service: Service) -> AnalysisResult:
    return service.result(course_id, analysis_id)


@router.post("/{analysis_id}/corrections", status_code=202)
def correct_analysis(course_id: str, analysis_id: str, payload: Corrections, service: Service) -> RunSummary:
    try:
        return service.revise(course_id, analysis_id, payload)
    except DocumentUnavailable:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/{analysis_id}/questions")
def question_bank(
    course_id: str, analysis_id: str, service: Service, filters: Annotated[BankFilters, Query()],
) -> QuestionBank:
    if filters.min_marks is not None and filters.max_marks is not None and filters.min_marks > filters.max_marks:
        raise HTTPException(status_code=422, detail="The lower marks bound must not exceed the upper bound.")
    return search_bank(service.result(course_id, analysis_id), filters)
