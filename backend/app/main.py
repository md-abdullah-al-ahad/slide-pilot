"""FastAPI application factory with OpenAPI docs and optional static SPA serving."""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.courses import router as courses_router
from app.api.final_exam import router as final_exam_router
from app.api.preparation import router as preparation_router
from app.api.routes import router
from app.api.simulation import router as simulation_router
from app.env import load_local_env
from app.final_exam.service import FinalExamService
from app.generation.synthesizer import StudySynthesizerAdapter
from app.preparation.service import RoadmapService
from app.preparation.storage import RoadmapConflict
from app.registry import APP_VERSION
from app.service import SlidePilotService
from app.simulation.service import SimulationService
from app.workspace.library import (
    CourseLibrary,
    DocumentUnavailable,
    WorkspaceNotFound,
    local_course_library,
    local_database_path,
)
from app.workspace.repository import SqliteStudyRepository, StudyRepository

_DEFAULT_STATIC = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"


def create_app(
    repository: StudyRepository | None = None,
    synthesizer_adapter: StudySynthesizerAdapter | None = None,
    static_dir: Path | None = None,
    course_library: CourseLibrary | None = None,
) -> FastAPI:
    """Create and configure the SlidePilot FastAPI application."""
    load_local_env()
    repo = repository or SqliteStudyRepository(local_database_path())
    library = course_library or local_course_library()
    library.initialize()
    app = FastAPI(
        title="SlidePilot API",
        version=APP_VERSION,
        description=(
            "RAG-powered, deterministic-rule-guided Phased Lecture Study Planner "
            "converting lecture decks into time-budgeted study phases."
        ),
    )
    app.state.service = SlidePilotService(
        repository=repo,
        synthesizer_adapter=synthesizer_adapter,
    )
    app.state.course_library = library
    app.state.final_exam = FinalExamService(library)
    app.state.final_exam.initialize()
    app.state.roadmaps = RoadmapService(app.state.final_exam)
    app.state.roadmaps.store.initialize()
    app.state.simulation = SimulationService(app.state.final_exam, app.state.roadmaps)
    app.state.simulation.initialize()
    app.include_router(router)
    app.include_router(courses_router)
    app.include_router(final_exam_router)
    app.include_router(preparation_router)
    app.include_router(simulation_router)

    @app.exception_handler(RoadmapConflict)
    def roadmap_conflict(request: Request, exc: RoadmapConflict) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @app.exception_handler(WorkspaceNotFound)
    def workspace_not_found(request: Request, exc: WorkspaceNotFound) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(DocumentUnavailable)
    def document_unavailable(request: Request, exc: DocumentUnavailable) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    dist_path = static_dir if static_dir is not None else _DEFAULT_STATIC
    if dist_path.exists() and (dist_path / "index.html").exists():
        assets_dir = dist_path / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            target = (dist_path / full_path).resolve()
            if full_path and target.is_relative_to(dist_path.resolve()) and target.is_file():
                return FileResponse(target)
            return FileResponse(dist_path / "index.html")

    return app


app = create_app()
