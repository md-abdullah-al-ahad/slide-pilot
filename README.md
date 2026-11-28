# SlidePilot — Phased Lecture Study Planner

**Course:** CSE 3206 – Software Engineering Sessional (Lab 6 Capstone)  
**Author:** Md. Abdullah Al Ahad (Roll: 2203133, Section: C, Series: 22, RUET)

SlidePilot converts lecture slide decks (`.pdf`, `.md`, `.txt`) and optional syllabus/exam topics into a **phased, time-budgeted study plan**. Instead of treating every slide equally or acting as an unconstrained chatbot, it tells students:
- **What to study** (ordered thematic phases with slide ranges)
- **Which concepts to study** (key terms, formulas, and cross-slide prerequisite links via RAG)
- **How much to study on each slide** (deterministic `Skip`, `Skim`, `Core`, or `Deep Dive` tiers and minute allocations fitted to available study time)

## Architecture & 5 Modules
1. **Slide Ingestion (`backend/app/ingestion/`)** — `SlideSourceAdapter` (`Adapter` pattern: PDF via `pypdf`, Markdown, TXT) + structural feature extraction and hygiene rules (`<= 15 MB`, rejects zero-text scanned PDFs).
2. **Deterministic Rules & Budget Engine (`backend/app/rules/`)** — Density scoring, depth tiers, and strict minute-budget packing (`sum(allocated_minutes) <= available_minutes`) with priority deferral (`skim -> core -> deep_dive`).
3. **Cross-Slide & Syllabus RAG (`backend/app/retrieval/`)** — `RetrievalStrategy` (`Strategy` pattern: `Bm25SlideRetrievalStrategy`, `HybridLexicalCharNgramStrategy`) boosting syllabus-matched slides and linking earlier prerequisite slides.
4. **Phased Study Generation (`backend/app/generation/`)** — `StudyModeStrategy` (`QuickCram`, `CtPrep`, `DeepMastery`) + `StudySynthesizerAdapter` (`GeminiStudySynthesizerAdapter` via `google-genai`, offline `GroundedLocalSynthesizerAdapter`, `MockStudySynthesizerAdapter`) + output validator.
5. **Workspace & Reporting (`backend/app/workspace/`, `backend/app/reporting/`)** — `StudyRepository` (`SqliteStudyRepository` / `InMemoryStudyRepository`), `ProgressSubject` (`Observer` pattern updating completion/weak phases & logs), and `PlanExporterFactory` (`Factory Method` pattern for Markdown, JSON, and `.ics` schedules).

## Self-Directed Tool Beyond Syllabus
- **Swagger / OpenAPI 3.1**: Interactive API documentation at `/docs`, machine-readable contract at `/openapi.json`, and automated contract tests in `backend/tests/test_api_and_openapi.py`.

## Quick Start

### Backend
```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/pytest -W error --cov=app --cov-report=term-missing -v
.venv/bin/uvicorn app.main:app --reload
```

### Frontend
```bash
cd frontend
npm ci
npx tsc --noEmit && npm test -- --run && npm run build
npm run dev
```

## Course library pilot

Start the backend as above. From `backend/`, start the local extraction worker in a second terminal.

```sh
.venv/bin/python -m app.workspace.worker
```

Open **My Courses** and create a course. Upload a syllabus, lecture, supporting material or past paper. Inspect the original and its extracted pages, or choose **Use in CT Preparation** from a ready lecture or supporting document. The CT screen is also available at `/ct`.

Use `.venv/bin/python -m app.workspace.worker --once` to process the current queue and exit. The API and worker share `backend/slide_pilot.db` and the private `backend/workspace-data/` directory by default. Set `SLIDEPILOT_DB_PATH` and `SLIDEPILOT_WORKSPACE_DIR` for both processes to use alternate locations. The existing CT Gemini integration accepts an optional `GEMINI_MODEL` override alongside `GEMINI_API_KEY`. When enabled, CT synthesis sends selected phase text to Gemini, including when the source is a course document. Library extraction itself stays local.

Open **Final Exam Preparation**, select a current syllabus, and choose **Analyze course**. Historical papers are optional. The analysis supplies syllabus coverage, separate priority and importance scores, past-paper trends and a question bank with original sources. Local scan processing uses Poppler and Tesseract. Gemini assistance is optional. See [Phase 2 operations, API and limitations](docs/final-exam-phase-2.md) and the [product expansion plan](docs/product-expansion.md).

After analysis, open **Study Roadmap** to set the examination date and availability, follow daily sessions, record practice, and export Markdown, JSON or a calendar. See the [Phase 3 roadmap and API guide](docs/final-exam-phase-3.md).

Open **Exam Practice** to inspect or adjust the examination blueprint, run past-paper or topic/family practice, generate validated historical or AI-grounded mocks, track timed attempts on physical paper, submit self-reported post-exam reviews, and schedule mock sessions in your roadmap. See the [Phase 4 simulation and mock exam guide](docs/final-exam-phase-4.md).

## Verification & CI
- Backend unit, mock, and OpenAPI contract tests: `pytest -W error --cov=app --cov-fail-under=85 -v`
- Frontend TypeScript, Vitest, and Vite build: `npx tsc --noEmit && npm test -- --run && npm run build`
- Headless Chromium Selenium E2E: `pytest ../e2e -v`
- Automated GitHub Actions CI runs on every push and pull request (`.github/workflows/ci.yml`).

## Lab 6 Documentation
- [SRS & Process Model](docs/srs-and-process-model.md)
- [UML Class Diagram](docs/uml/architecture-class-diagram.svg) & [Pattern Rationale](docs/uml/design-patterns-rationale.md)
- [Git Workflow & Merge Conflict Evidence](docs/git-workflow-evidence.md)
- [Learning Log & Reflection Essay](docs/learning-log-and-reflection.md)
- [Compiled Lab 6 Report PDF](docs/report/CSE3206_Lab6_Report.pdf)
