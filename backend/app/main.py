"""FastAPI application factory with OpenAPI docs and optional static SPA serving."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import router
from app.generation.synthesizer import StudySynthesizerAdapter
from app.registry import APP_VERSION
from app.service import SlidePilotService
from app.workspace.repository import SqliteStudyRepository, StudyRepository

_DEFAULT_DB = Path(__file__).resolve().parent.parent / "slide_pilot.db"
_DEFAULT_STATIC = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"


def create_app(
    repository: StudyRepository | None = None,
    synthesizer_adapter: StudySynthesizerAdapter | None = None,
    static_dir: Path | None = None,
) -> FastAPI:
    """Create and configure the SlidePilot FastAPI application."""
    repo = repository or SqliteStudyRepository(_DEFAULT_DB)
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
    app.include_router(router)

    dist_path = static_dir if static_dir is not None else _DEFAULT_STATIC
    if dist_path.exists() and (dist_path / "index.html").exists():
        assets_dir = dist_path / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            target = dist_path / full_path
            if full_path and target.is_file():
                return FileResponse(target)
            return FileResponse(dist_path / "index.html")

    return app


app = create_app()
