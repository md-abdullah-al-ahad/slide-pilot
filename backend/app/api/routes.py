"""FastAPI REST route handlers for SlidePilot."""

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response

from app.api.schemas import (
    ActivityEventSchema,
    CrossReferenceSchema,
    DeleteResponseSchema,
    HealthResponse,
    PhaseProgressUpdateSchema,
    RebudgetRequestSchema,
    SlideAnalysisSchema,
    StudyPhaseSchema,
    StudyPlanResponseSchema,
    StudyPlanSummarySchema,
)
from app.ingestion.adapters import IngestionError
from app.models import StudyPlan
from app.registry import APP_VERSION
from app.service import SlidePilotService, compute_progress_metrics

router = APIRouter(prefix="/api", tags=["SlidePilot"])


def _get_service(request: Request) -> SlidePilotService:
    return request.app.state.service


def _to_plan_response(plan: StudyPlan) -> StudyPlanResponseSchema:
    metrics = compute_progress_metrics(plan)
    return StudyPlanResponseSchema(
        id=plan.id,
        title=plan.title,
        source_format=plan.source_format,
        study_mode=plan.study_mode,
        retrieval_strategy=plan.retrieval_strategy,
        available_minutes=plan.available_minutes,
        total_allocated_minutes=plan.total_allocated_minutes,
        created_at=plan.created_at,
        syllabus_text=plan.syllabus_text,
        completed_phases=metrics["completed_phases"],
        total_phases=metrics["total_phases"],
        completion_pct=metrics["completion_pct"],
        remaining_minutes=metrics["remaining_minutes"],
        low_confidence_phase_ids=metrics["low_confidence_phase_ids"],
        slide_analyses=[
            SlideAnalysisSchema(
                slide_no=a.slide_no,
                title=a.title,
                density_score=a.density_score,
                syllabus_score=a.syllabus_score,
                depth_tier=a.depth_tier,
                recommended_minutes=a.recommended_minutes,
                allocated_minutes=a.allocated_minutes,
                deferred=a.deferred,
                reason_tags=list(a.reason_tags),
            )
            for a in plan.slide_analyses
        ],
        phases=[
            StudyPhaseSchema(
                id=p.id,
                phase_index=p.phase_index,
                phase_title=p.phase_title,
                slide_numbers=list(p.slide_numbers),
                allocated_minutes=p.allocated_minutes,
                primary_depth=p.primary_depth,
                concepts_to_study=list(p.concepts_to_study),
                what_to_focus=p.what_to_focus,
                what_to_skim=p.what_to_skim,
                cross_refs=[
                    CrossReferenceSchema(
                        from_slide_no=r.from_slide_no,
                        to_slide_no=r.to_slide_no,
                        shared_terms=list(r.shared_terms),
                        score=r.score,
                        note=r.note,
                    )
                    for r in p.cross_refs
                ],
                self_check_questions=list(p.self_check_questions),
                completed=p.completed,
                confidence_rating=p.confidence_rating,
            )
            for p in plan.phases
        ],
    )


@router.get("/health", response_model=HealthResponse)
def health(request: Request) -> HealthResponse:
    svc = _get_service(request)
    return HealthResponse(
        status="ok",
        version=APP_VERSION,
        synthesizer_mode=svc.synthesizer_mode,
        total_plans=len(svc.list_plans()),
    )


@router.post("/plans/generate", response_model=StudyPlanResponseSchema, status_code=status.HTTP_201_CREATED)
async def generate_plan(
    request: Request,
    file: UploadFile | None = File(default=None),
    sample_id: str | None = Form(default=None),
    syllabus_text: str = Form(default=""),
    available_minutes: int = Form(default=60),
    study_mode: str = Form(default="ct_prep"),
    retrieval_strategy: str = Form(default="bm25"),
) -> StudyPlanResponseSchema:
    svc = _get_service(request)
    try:
        if file is not None:
            raw_bytes = await file.read()
            filename = file.filename or "slides.txt"
        elif sample_id:
            raw_bytes, filename, default_syllabus = svc.load_sample(sample_id)
            if not syllabus_text.strip():
                syllabus_text = default_syllabus
        else:
            raise IngestionError("Provide either an uploaded slide file or a valid sample_id.")

        plan = svc.generate_plan(
            raw_bytes=raw_bytes,
            filename=filename,
            syllabus_text=syllabus_text,
            available_minutes=available_minutes,
            study_mode=study_mode,
            retrieval_strategy=retrieval_strategy,
        )
    except (IngestionError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return _to_plan_response(plan)


@router.get("/plans", response_model=list[StudyPlanSummarySchema])
def list_plans(request: Request) -> list[StudyPlanSummarySchema]:
    svc = _get_service(request)
    summaries: list[StudyPlanSummarySchema] = []
    for plan in svc.list_plans():
        metrics = compute_progress_metrics(plan)
        summaries.append(
            StudyPlanSummarySchema(
                id=plan.id,
                title=plan.title,
                source_format=plan.source_format,
                study_mode=plan.study_mode,
                retrieval_strategy=plan.retrieval_strategy,
                available_minutes=plan.available_minutes,
                total_allocated_minutes=plan.total_allocated_minutes,
                total_slides=len(plan.slide_analyses),
                total_phases=metrics["total_phases"],
                completed_phases=metrics["completed_phases"],
                completion_pct=metrics["completion_pct"],
                remaining_minutes=metrics["remaining_minutes"],
                created_at=plan.created_at,
            )
        )
    return summaries


@router.get("/plans/{plan_id}", response_model=StudyPlanResponseSchema)
def get_plan(plan_id: str, request: Request) -> StudyPlanResponseSchema:
    plan = _get_service(request).get_plan(plan_id)
    if plan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Study plan not found.")
    return _to_plan_response(plan)


@router.delete("/plans/{plan_id}", response_model=DeleteResponseSchema)
def delete_plan(plan_id: str, request: Request) -> DeleteResponseSchema:
    if not _get_service(request).delete_plan(plan_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Study plan not found.")
    return DeleteResponseSchema(deleted=True)


@router.post("/plans/{plan_id}/rebudget", response_model=StudyPlanResponseSchema)
def rebudget_plan(plan_id: str, payload: RebudgetRequestSchema, request: Request) -> StudyPlanResponseSchema:
    svc = _get_service(request)
    try:
        plan = svc.rebudget_plan(
            plan_id=plan_id,
            available_minutes=payload.available_minutes,
            study_mode=payload.study_mode,
            retrieval_strategy=payload.retrieval_strategy,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    if plan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Study plan not found.")
    return _to_plan_response(plan)


@router.patch("/plans/{plan_id}/phases/{phase_id}", response_model=StudyPlanResponseSchema)
def update_phase(
    plan_id: str,
    phase_id: str,
    payload: PhaseProgressUpdateSchema,
    request: Request,
) -> StudyPlanResponseSchema:
    plan = _get_service(request).update_phase_progress(
        plan_id=plan_id,
        phase_id=phase_id,
        completed=payload.completed,
        confidence_rating=payload.confidence_rating,
    )
    if plan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan or phase not found.")
    return _to_plan_response(plan)


@router.get("/plans/{plan_id}/export")
def export_plan(
    plan_id: str,
    request: Request,
    format: str = Query(default="markdown"),
) -> Response:
    try:
        result = _get_service(request).export_plan(plan_id, format)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Study plan not found.")
    content, media_type, ext = result
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="study-plan-{plan_id}.{ext}"'},
    )


@router.get("/activity", response_model=list[ActivityEventSchema])
def list_activity(request: Request, plan_id: str | None = Query(default=None)) -> list[ActivityEventSchema]:
    events = _get_service(request).list_activity(plan_id)
    return [
        ActivityEventSchema(
            id=e.id,
            plan_id=e.plan_id,
            event_type=e.event_type,
            message=e.message,
            recorded_at=e.recorded_at,
        )
        for e in events
    ]
