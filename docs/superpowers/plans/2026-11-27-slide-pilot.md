# SlidePilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build SlidePilot — a RAG-powered, deterministic-rule-guided Phased Lecture Study Planner (`PDF`/`MD`/`TXT` slides -> ordered study phases, concept focus, per-slide `Skip/Skim/Core/Deep Dive` depth & minute budgets) plus full CSE 3206 Lab 6 CI, Selenium, GitHub PR/conflict workflow, and report deliverables.

**Architecture:** Decoupled monorepo with a FastAPI + SQLite Python backend (`backend/`) and a React + Vite + TypeScript frontend (`frontend/`). In E2E and CI, FastAPI serves `frontend/dist` on a single origin so headless Chromium Selenium runs without multi-server startup races. Live mode supports `google-genai` (`GEMINI_API_KEY`) phase synthesis while defaulting cleanly to a deterministic offline grounded synthesizer and mockable interfaces so all unit tests (`>= 85%` coverage) and CI run 100% offline on CPU.

**Tech Stack:** Python 3.14, FastAPI, Pydantic v2, `pypdf`, NumPy, SQLite (`sqlite3`), `google-genai`, PyTest + pytest-cov, React + TypeScript + Vite + Vitest, Selenium + Chromium, GitHub Actions, Typst 0.15.1.

**Spec:** `docs/superpowers/specs/2026-11-27-slide-pilot-design.md`

## Global Constraints

- 5 backend modules (`ingestion`, `rules`, `retrieval`, `generation`, `workspace`+`reporting`) with SQLite persistence.
- 4 GoF patterns across 3 categories: `Adapter` (Structural), `Strategy` (Behavioral), `Observer` (Behavioral), `Factory Method` (Creational).
- Self-directed SE tool beyond syllabus: Swagger / OpenAPI (`/docs`, `/openapi.json`) with automated contract tests.
- All tests and CI run 100% offline on CPU with zero required API keys (`>= 85%` backend line coverage).
- Strict minute budget invariant: `sum(allocated_minutes) <= available_minutes` for every deck and budget `15..360`.
- Zero emojis across code, terminal output, docs, commits, and reports.

## Review Focus

- **Scanned image-only or malformed uploads (`ingestion`):** Empty files, unsupported extensions, `> 15 MB` payloads, or PDFs with zero extractable text must raise `IngestionError` (`HTTP 422`), never produce empty phases or divide-by-zero errors.
- **Tight budgets below floor sums (`rules`):** A 40-slide deck with `available_minutes=15` or `60` where floor minutes exceed budget must cleanly defer `skim` -> `core` -> `deep_dive` slides (`deferred=True`, `allocated_minutes=0`) so total allocated minutes never exceed `available_minutes`.
- **Boilerplate & empty syllabus edge cases (`rules`, `retrieval`):** Title/outline/thank-you slides must classify as `skip` (`0 min`) unless dense (`word_count >= 35`); empty/whitespace `syllabus_text` must yield zero boosts cleanly without division by zero.
- **Unpredictable or partial LLM output (`generation`):** `GeminiStudySynthesizerAdapter` errors or invalid outputs (missing concepts, wrong question count, altered slide numbers/minutes) must fall back or be repaired by the deterministic validator without changing Module 2's slide assignments or minutes.
- **Re-budget & invalid phase updates (`workspace`, `api`):** Re-budgeting a plan with a new `available_minutes` or `study_mode` must rebuild phases cleanly from persisted `ParsedDeck` without re-upload; invalid `confidence_rating` outside `1..5` or unknown `phase_id` must return `HTTP 422`/`404` without triggering observers.

---

### Task 1: Scaffolding, Domain Models & Demo Lecture Fixtures (`main`)

**Files:**
- Create: `backend/pyproject.toml`, `.gitignore`, `README.md`
- Create: `backend/app/__init__.py`, `backend/app/models.py`
- Create: `backend/fixtures/adversarial_search_demo.md` (18-slide realistic AI lecture deck covering Title, Agenda, Game Playing Intro, Minimax Definition + Pseudocode + Trace, Complexity, Alpha-Beta Pruning + Cutoff Math, Expectimax, Summary, Thank You)
- Create: `backend/fixtures/adversarial_search_syllabus.txt` (sample CT topics: `Minimax algorithm, Alpha-Beta pruning, Game tree complexity`)

**Interfaces:**
- Produces in `backend/app/models.py`:
  - `SlideContent(slide_no: int, title: str, raw_text: str, word_count: int, bullet_count: int, formula_token_count: int, code_line_count: int, key_terms: tuple[str, ...], is_boilerplate: bool)`
  - `ParsedDeck(title: str, source_format: str, slides: tuple[SlideContent, ...])`
  - `CrossReference(from_slide_no: int, to_slide_no: int, shared_terms: tuple[str, ...], score: float, note: str)`
  - `SlideAnalysis(slide_no: int, title: str, density_score: float, syllabus_score: float, depth_tier: str, recommended_minutes: int, allocated_minutes: int, deferred: bool, reason_tags: tuple[str, ...])`
  - `PhaseDraft(phase_index: int, slide_numbers: tuple[int, ...], allocated_minutes: int, primary_depth: str, cross_refs: tuple[CrossReference, ...])`
  - `PhaseContent(phase_title: str, concepts_to_study: tuple[str, ...], what_to_focus: str, what_to_skim: str, self_check_questions: tuple[str, ...])`
  - `StudyPhase(id: str, phase_index: int, phase_title: str, slide_numbers: tuple[int, ...], allocated_minutes: int, primary_depth: str, concepts_to_study: tuple[str, ...], what_to_focus: str, what_to_skim: str, cross_refs: tuple[CrossReference, ...], self_check_questions: tuple[str, ...], completed: bool = False, confidence_rating: int | None = None)`
  - `StudyPlan(id: str, title: str, source_format: str, study_mode: str, retrieval_strategy: str, available_minutes: int, total_allocated_minutes: int, created_at: str, deck: ParsedDeck, syllabus_text: str, slide_analyses: tuple[SlideAnalysis, ...], phases: tuple[StudyPhase, ...])`
  - `ActivityEvent(id: str, plan_id: str, event_type: str, message: str, recorded_at: str)`

- [ ] **Step 1:** Create `backend/pyproject.toml` (`fastapi`, `uvicorn[standard]`, `pypdf`, `numpy`, `pydantic>=2.0`, `python-multipart`, `google-genai`; dev: `pytest`, `pytest-cov`, `httpx`, `selenium`), `.gitignore`, and `README.md`.
- [ ] **Step 2:** Create `backend/app/models.py` with all frozen dataclasses above.
- [ ] **Step 3:** Create realistic 18-slide `backend/fixtures/adversarial_search_demo.md` and `backend/fixtures/adversarial_search_syllabus.txt` (including boilerplate Title/Outline/Thank-You slides, medium concept slides, and dense Minimax/Alpha-Beta formula+pseudocode slides).
- [ ] **Step 4:** Set up Python venv and verify:
  Run: `cd backend && python3 -m venv .venv && .venv/bin/pip install -e ".[dev]" && .venv/bin/python -c "from app.models import StudyPlan, SlideAnalysis; print('OK')"`
  Expected: `OK`
- [ ] **Step 5:** Commit Task 1 on `main`.

---

### Task 2: Module 1 — Slide Ingestion & Structure Parser (`feat/slide-ingestion` -> PR #1 Accepted)

**Files:**
- Create: `backend/app/ingestion/__init__.py`
- Create: `backend/app/ingestion/adapters.py`
- Test: `backend/tests/test_ingestion.py`

**Interfaces:**
- Consumes: `SlideContent`, `ParsedDeck` from `app.models`
- Produces in `adapters.py`:
  - `class IngestionError(ValueError)`
  - `extract_slide_features(slide_no: int, title: str, body: str) -> SlideContent`
  - `class SlideSourceAdapter(ABC)`: `parse(self, raw_bytes: bytes, filename: str) -> ParsedDeck`
  - `PdfSlideAdapter`, `MarkdownSlideAdapter`, `TextSlideAdapter`
  - `get_slide_adapter(filename: str) -> SlideSourceAdapter`

- [ ] **Step 1:** Write failing tests in `test_ingestion.py` for Markdown heading/`---` splitting, TXT `Slide N:` splitting, programmatic multi-page PDF extraction (generating an in-memory PDF or using `pypdf` writer in test fixture), boilerplate detection (`Outline`, `Thank You` with `<35` words vs dense slide with `>=35` words — Review Focus #3), formula/code counting, and rejecting unsupported/empty/zero-text PDFs (Review Focus #1).
- [ ] **Step 2:** Run `cd backend && .venv/bin/pytest tests/test_ingestion.py -v` -> verify FAIL.
- [ ] **Step 3:** Implement `adapters.py`.
- [ ] **Step 4:** Run `cd backend && .venv/bin/pytest tests/test_ingestion.py -v` -> verify PASS.
- [ ] **Step 5:** Push `feat/slide-ingestion`, open PR #1, merge into `main`.

---

### Task 3: Module 2 & 3 — Deterministic Rules, Budget Packer & Cross-Slide RAG (`feat/rules-and-rag` -> PR #2 Revised & Merged)

**Files:**
- Create: `backend/app/retrieval/__init__.py`
- Create: `backend/app/retrieval/rag.py`
- Create: `backend/app/rules/__init__.py`
- Create: `backend/app/rules/engine.py`
- Test: `backend/tests/test_rules_and_rag.py`

**Interfaces:**
- Consumes: `ParsedDeck`, `SlideContent`, `CrossReference`, `SlideAnalysis`, `PhaseDraft` from `app.models`
- Produces:
  - `retrieval/rag.py`: `RetrievalStrategy` ABC, `Bm25SlideRetrievalStrategy`, `HybridLexicalCharNgramStrategy`, `get_retrieval_strategy(name: str)`
  - `rules/engine.py`: `analyze_slides(deck: ParsedDeck, syllabus_scores: dict[int, float]) -> tuple[SlideAnalysis, ...]`, `pack_phases(deck: ParsedDeck, analyses: tuple[SlideAnalysis, ...], retrieval: RetrievalStrategy, available_minutes: int, concentration_power: float = 1.0, defer_skim_below: float = 0.0) -> tuple[tuple[SlideAnalysis, ...], tuple[PhaseDraft, ...]]`

- [ ] **Step 1:** Write failing tests in `test_rules_and_rag.py` covering BM25 vs Hybrid syllabus scoring, empty syllabus handling (Review Focus #3), prerequisite link discovery (`from_slide_no < to_slide_no`), boilerplate `skip (0 min)` vs `skim`/`core`/`deep_dive` classification, strict `sum(allocated_minutes) <= available_minutes` under extreme tight budget (`available_minutes=15` on 18-slide demo deck — Review Focus #2), and concentration difference (`concentration_power=2.0` vs `0.6`).
- [ ] **Step 2:** Run `cd backend && .venv/bin/pytest tests/test_rules_and_rag.py -v` -> verify FAIL.
- [ ] **Step 3:** Implement `rag.py` and `engine.py`.
- [ ] **Step 4:** Run `cd backend && .venv/bin/pytest tests/test_rules_and_rag.py -v` -> verify PASS.
- [ ] **Step 5:** Push `feat/rules-and-rag`, open PR #2, post review note + push a revision commit refining edge-case budget clamping, verify tests, and merge.

---

### Task 4: Module 4 — Study Mode Strategies, Synthesizer Adapters & Output Validator (`feat/study-generation`)

**Files:**
- Create: `backend/app/registry.py`
- Create: `backend/app/generation/__init__.py`
- Create: `backend/app/generation/synthesizer.py`
- Test: `backend/tests/test_generation.py`

**Interfaces:**
- Consumes: `PhaseDraft`, `SlideContent`, `PhaseContent`, `StudyPhase` from `app.models`
- Produces:
  - `registry.py`: `APP_VERSION`, `MAX_UPLOAD_BYTES`, `SUPPORTED_MODES`, `SUPPORTED_RETRIEVAL_STRATEGIES`
  - `generation/synthesizer.py`: `StudyModeStrategy` (`QuickCramStrategy`, `CtPrepStrategy`, `DeepMasteryStrategy`, `get_study_mode_strategy`), `StudySynthesizerAdapter` (`GroundedLocalSynthesizerAdapter`, `GeminiStudySynthesizerAdapter`, `MockStudySynthesizerAdapter`), `validate_phase_content(content, draft, mode_strategy, slides)`, `StudyGenerationService`.

- [ ] **Step 1:** Write failing tests in `test_generation.py` for all 3 `StudyModeStrategy` configs, `GroundedLocalSynthesizerAdapter` producing non-empty concepts/focus/skim/questions, validator repairing malformed/wrong-question-count adapter output without changing `draft.allocated_minutes` or `slide_numbers` (Review Focus #4), and fallback to `GroundedLocalSynthesizerAdapter` when live adapter raises (Review Focus #5).
- [ ] **Step 2:** Run `cd backend && .venv/bin/pytest tests/test_generation.py -v` -> verify FAIL.
- [ ] **Step 3:** Implement `registry.py` and `synthesizer.py`.
- [ ] **Step 4:** Run `cd backend && .venv/bin/pytest tests/test_generation.py -v` -> verify PASS.
- [ ] **Step 5:** Commit on `feat/study-generation`.

---

### Task 5: Module 5 — SQLite Repository, Progress Observers & Exporter Factory (`feat/workspace-reporting` + Merge Conflict)

**Files:**
- Modify: `backend/app/registry.py` (adds `SUPPORTED_EXPORT_FORMATS`, `DEFAULT_AVAILABLE_MINUTES` on the shared config block to produce a real, documented merge conflict with `feat/study-generation`)
- Create: `backend/app/workspace/__init__.py`
- Create: `backend/app/workspace/repository.py`
- Create: `backend/app/workspace/observers.py`
- Create: `backend/app/reporting/__init__.py`
- Create: `backend/app/reporting/exporters.py`
- Test: `backend/tests/test_workspace_and_reporting.py`

**Interfaces:**
- Consumes: `StudyPlan`, `StudyPhase`, `ActivityEvent` from `app.models`
- Produces:
  - `workspace/repository.py`: `StudyRepository` ABC, `InMemoryStudyRepository`, `SqliteStudyRepository`
  - `workspace/observers.py`: `ProgressObserver` ABC, `PlanProgressObserver`, `StudyLogObserver`, `ProgressSubject`
  - `reporting/exporters.py`: `StudyPlanExporter` ABC, `MarkdownPlanExporter`, `JsonPlanExporter`, `IcsCalendarExporter`, `PlanExporterFactory.create(fmt: str)`

- [ ] **Step 1:** Write failing tests in `test_workspace_and_reporting.py` for `SqliteStudyRepository` CRUD (persisting `ParsedDeck` + `syllabus_text`), `InMemoryStudyRepository` parity, `ProgressSubject` notifying observers on phase completion/confidence update, and `PlanExporterFactory` generating valid Markdown/JSON/RFC-5545 `.ics` (`BEGIN:VCALENDAR` ... `BEGIN:VEVENT`).
- [ ] **Step 2:** Run `cd backend && .venv/bin/pytest tests/test_workspace_and_reporting.py -v` -> verify FAIL.
- [ ] **Step 3:** Implement `repository.py`, `observers.py`, `exporters.py`, and `registry.py` update.
- [ ] **Step 4:** Run `cd backend && .venv/bin/pytest tests/test_workspace_and_reporting.py -v` -> verify PASS.
- [ ] **Step 5:** Merge `feat/study-generation` then `feat/workspace-reporting` into `main`; resolve the real merge conflict in `backend/app/registry.py`, verify full test pass, and document the conflict & resolution for `docs/git-workflow-evidence.md`.

---

### Task 6: FastAPI REST API, OpenAPI Contract & Static SPA Serving (`feat/api-openapi`)

**Files:**
- Create: `backend/app/service.py`
- Create: `backend/app/api/__init__.py`
- Create: `backend/app/api/schemas.py`
- Create: `backend/app/api/routes.py`
- Create: `backend/app/main.py`
- Test: `backend/tests/test_api_and_openapi.py`

**Interfaces:**
- Produces: `create_app(repository, synthesizer, static_dir) -> FastAPI` with `/docs`, `/openapi.json`, and all `/api/*` endpoints from Section 6 of the spec.

- [ ] **Step 1:** Write failing API + OpenAPI contract tests in `test_api_and_openapi.py` using `TestClient` + `InMemoryStudyRepository` + `MockStudySynthesizerAdapter` covering `/api/health`, `/api/plans/generate` (demo fixture + uploaded MD/PDF + `422` invalid file), `/api/plans/{id}/rebudget` (minutes-only vs mode change), `/api/plans/{id}/phases/{phase_id}` (valid update + `422`/`404` edge cases — Review Focus #5), `/api/plans/{id}/export` (`markdown`, `json`, `ics`), `/api/activity`, and `/openapi.json` schema validation.
- [ ] **Step 2:** Run `cd backend && .venv/bin/pytest tests/test_api_and_openapi.py -v` -> verify FAIL.
- [ ] **Step 3:** Implement `service.py`, `schemas.py`, `routes.py`, `main.py` (with static `frontend/dist` mount when present).
- [ ] **Step 4:** Run full backend suite with coverage:
  Run: `cd backend && .venv/bin/pytest --cov=app --cov-report=term-missing -v`
  Expected: All tests PASS, `>= 85%` coverage.
- [ ] **Step 5:** Push `feat/api-openapi`, open and merge PR.

---

### Task 7: React + TypeScript Frontend SPA (`feat/frontend-ui`)

**Files:**
- Create: `frontend/package.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/index.html`
- Create: `frontend/src/main.tsx`, `frontend/src/App.tsx`, `frontend/src/styles.css`
- Create: `frontend/src/api/client.ts`, `frontend/src/api/types.ts`
- Create: `frontend/src/components/DeckUpload.tsx`, `PhaseTimeline.tsx`, `SlideDepthMatrix.tsx`, `ExportPanel.tsx`
- Test: `frontend/src/__tests__/App.test.tsx`

**Interfaces:**
- Consumes: `/api/*` OpenAPI endpoints from Task 6.
- Produces: Built `frontend/dist/` with stable `data-testid` attributes (`upload-file-input`, `load-demo-btn`, `syllabus-input`, `minutes-slider`, `mode-select`, `generate-plan-btn`, `summary-allocated-minutes`, `summary-completion-pct`, `phase-card-0`, `phase-complete-0`, `phase-confidence-0`, `rebudget-btn`, `tab-slides`, `slide-row-1`, `tab-export`, `export-format-select`, `export-preview`, `export-download-btn`).

- [ ] **Step 1:** Initialize Vite + React + TypeScript + Vitest (`@testing-library/react`, `jsdom`) with `/api` proxy to `:8000`.
- [ ] **Step 2:** Write failing Vitest tests in `App.test.tsx` mocking `fetch`.
- [ ] **Step 3:** Run `cd frontend && npm test -- --run` -> verify FAIL.
- [ ] **Step 4:** Implement typed API client and all 4 UI components.
- [ ] **Step 5:** Verify TS, Vitest, and production build:
  Run: `cd frontend && npx tsc --noEmit && npm test -- --run && npm run build`
  Expected: Zero TS errors, all Vitest tests PASS, `frontend/dist/` built.
- [ ] **Step 6:** Push `feat/frontend-ui`, open and merge PR.

---

### Task 8: Headless Selenium E2E Suite & GitHub Actions CI (`feat/e2e-ci`)

**Files:**
- Create: `e2e/test_slide_pilot_e2e.py`
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1:** Write `e2e/test_slide_pilot_e2e.py` booting single `uvicorn` server (`SqliteStudyRepository(tmp_db)` + built `frontend/dist`) and driving headless Chromium via Selenium: click `load-demo-btn` -> enter syllabus topic -> click `generate-plan-btn` -> verify phases & allocated minutes -> switch to `tab-slides` and verify `Skip` + `Deep Dive` badges -> change `minutes-slider` & click `rebudget-btn` -> check `phase-complete-0` & set confidence -> switch to `tab-export`, choose `ics`, verify `BEGIN:VCALENDAR` preview.
- [ ] **Step 2:** Run locally: `cd backend && .venv/bin/pytest ../e2e/test_slide_pilot_e2e.py -v` -> verify PASS.
- [ ] **Step 3:** Add `.github/workflows/ci.yml` running backend `pytest --cov`, frontend `tsc` + `vitest` + `build`, and headless Selenium E2E.
- [ ] **Step 4:** Push `feat/e2e-ci`, open PR, confirm GitHub Actions CI passes green, and merge.

---

### Task 9: Lab 6 Academic Deliverables & Submission Package (`docs/lab6-deliverables`)

**Files:**
- Create: `docs/srs-and-process-model.md` (FRs, NFRs, user stories, UI mockup/screenshots, Iterative Agile justification)
- Create: `docs/uml/architecture-class-diagram.svg` (OMG UML class diagram for all 5 modules & 4 patterns + rejected alternatives)
- Create: `docs/git-workflow-evidence.md` (branching, accepted PR #1, revised PR #2, `registry.py` merge conflict log)
- Create: `docs/learning-log-and-reflection.md` (structured learning log + verified **500–700 word** reflection essay)
- Create: `docs/report/lab6-report.typ` & `docs/report/CSE3206_Lab6_Report.pdf`

- [ ] **Step 1:** Write `docs/srs-and-process-model.md`, OMG UML SVG diagram, and `docs/git-workflow-evidence.md` from actual PR/CI/coverage outputs.
- [ ] **Step 2:** Write `docs/learning-log-and-reflection.md` and verify reflection essay word count (`wc -w`) stays strictly within `500–700` words.
- [ ] **Step 3:** Compile `docs/report/CSE3206_Lab6_Report.pdf` via `typst 0.15.1` and visually inspect rendered pages.
- [ ] **Step 4:** Push `docs/lab6-deliverables`, open and merge final PR.
