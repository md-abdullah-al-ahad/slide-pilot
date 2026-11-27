# Design Specification: SlidePilot (RAG-Powered Phased Lecture Study Planner)

**Date:** 2026-11-27  
**Course:** CSE 3206 – Software Engineering Sessional (Lab 6 Capstone / CO4, PO12)  
**Author:** Md. Abdullah Al Ahad  

---

## 1. Intent & Why

When preparing for a class test or final exam from a 30–60 slide university lecture PDF, students usually read slides linearly from Slide 1 to Slide 50—wasting time on title, outline, and recap slides while under-allocating time to dense algorithmic, mathematical, or exam-relevant slides. Generic AI chatbots summarize decks into flat paragraphs without deterministic minute budgets, slide-level study depth ratings, or persistent phase tracking.

**SlidePilot** converts any uploaded lecture slide deck (`PDF`, `Markdown`, or `TXT`)—optionally paired with a syllabus or past-exam topic list—into a **phased, time-budgeted study plan**. For every slide and study phase, it answers three concrete questions:
1. **What to study** (ordered thematic phases with exact slide ranges)
2. **Which concepts to study** (ranked concepts, definitions, formulas, and cross-slide prerequisites retrieved via RAG)
3. **How much to study on each slide** (deterministic depth tier `Skip` / `Skim` / `Core` / `Deep Dive` and exact minute allocation fitted to the student's available study time)

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Implement **5 modular backend components** (`ingestion`, `rules`, `retrieval`, `generation`, `workspace`+`reporting`) backed by **SQLite** persistence.
- Implement **4 Gang of Four design patterns across 3 categories** (`Adapter`, `Strategy`, `Factory Method`, `Observer`), each with a clear architectural justification and documented rejected alternative.
- Enforce an explicit, unit-testable **Deterministic Rule Set** for slide boilerplate detection, concept/formula/code density scoring, depth classification, prerequisite preservation, and minute-budget fitting.
- Support optional **live AI synthesis** via `google-genai` (`GEMINI_API_KEY`) alongside a **deterministic offline grounded synthesizer** and mockable interfaces so `pytest` (`>= 85%` coverage) and GitHub Actions CI run **100% offline on CPU**.
- Deliver an interactive **React + TypeScript** SPA (upload deck + syllabus topics, adjust available minutes and study mode, inspect phase timeline & slide-by-slide depth matrix, track completion/confidence, export Markdown/JSON/`.ics` calendar) served alongside **Swagger / OpenAPI** (`/docs`, `/openapi.json`) as the self-directed SE tool.
- Include headless **Selenium** E2E verification, **GitHub Actions CI**, staged **GitHub PR/merge-conflict workflow**, and all **Lab 6 academic deliverables**.

### Non-Goals
- OCR of purely scanned image-only PDFs without an embedded text layer (handled cleanly by rejecting zero-text PDFs with an actionable `HTTP 422` message).
- Multi-user authentication/OAuth or cloud hosting (single local student workspace).
- Generic free-form chat threads.

### Anti-Goals
- Letting an LLM invent arbitrary study minutes or skip deterministic time-budget constraints.
- Allocating study minutes equally across title/thank-you slides and heavy algorithm slides.
- Coupling FastAPI route handlers directly to `pypdf`, `google-genai`, or SQLite SQL statements.

---

## 3. Constraints

- **Solo Lab 6 Scope & Viva:** Clear, modular codebase explainable end-to-end in a **5-minute live demo and viva** (using built-in demo slide fixtures or any real RUET lecture PDF).
- **Offline CI Execution:** All unit tests, frontend checks, and headless Selenium E2E tests must pass on CPU in GitHub Actions without API keys or external network calls.
- **Git & Academic Deliverables:** Feature branches, at least 1 accepted PR, 1 revised PR, 1 documented merge conflict resolution, meaningful commits, `README.md`, SRS/process model, UI mockup, OMG UML class diagrams, test coverage summary, learning log, 500–700 word reflection essay, and compiled PDF report.

---

## 4. Approaches Considered

| Approach | Description | Trade-offs | Verdict |
|---|---|---|---|
| **1. FastAPI + Jinja2/HTMX Monolith** | Server-rendered HTML pages with minimal JS. | Single language, but less responsive for live minute-budget re-packing, slide depth filtering, and interactive phase tracking. | Not selected |
| **2. Decoupled FastAPI + React/TypeScript SPA (Selected)** | Python/FastAPI backend (`pypdf`, NumPy, SQLite, `google-genai`) + React/Vite/TypeScript SPA; FastAPI serves `frontend/dist` in E2E/CI on one origin. | Interactive UX and clean separation between numerical/RAG logic and frontend, without multi-server Selenium flakiness in CI. | **Selected** |
| **3. Pure LLM Wrapper** | Send raw PDF text to Gemini/ChatGPT to summarize into phases. | Fails deterministic time budgeting, fluctuates across runs, cannot unit-test rules, and degrades into conventional chatbot output. | Rejected |

---

## 5. System Architecture & Functional Modules

### Repository Layout
```text
slide-pilot/
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI app, OpenAPI metadata, static SPA serving
│   │   ├── registry.py              # Shared app constants, study modes, depth tiers, export formats
│   │   ├── models.py                # Canonical frozen domain dataclasses
│   │   ├── api/                     # Pydantic v2 schemas & REST routes
│   │   ├── ingestion/               # Module 1: SlideSourceAdapter (PDF/MD/TXT) & structural extraction
│   │   ├── rules/                   # Module 2: Deterministic density scoring, depth tier & time-budget packer
│   │   ├── retrieval/               # Module 3: Cross-slide & syllabus RAG Strategy (BM25 / Hybrid)
│   │   ├── generation/              # Module 4: StudyModeStrategy, Gemini/Offline Synthesizer Adapters & validator
│   │   ├── workspace/               # Module 5a: StudyRepository (SQLite/InMemory) & Progress Observers
│   │   └── reporting/               # Module 5b: PlanExporterFactory (Markdown, JSON, ICS calendar)
│   ├── fixtures/                    # Demo lecture decks (Markdown/PDF) + sample syllabus topics
│   ├── tests/                       # PyTest TDD unit, mock, and OpenAPI contract tests
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── api/                     # Typed client matching OpenAPI schema
│   │   ├── components/              # DeckUpload, PhaseTimeline, SlideDepthMatrix, ExportPanel
│   │   └── App.tsx
│   ├── package.json
│   └── vite.config.ts
├── e2e/
│   └── test_slide_pilot_e2e.py      # Headless Selenium E2E suite
├── docs/
│   ├── superpowers/specs/           # Design spec
│   ├── srs-and-process-model.md     # FRs, NFRs, user stories, mockup, Iterative Agile justification
│   ├── uml/                         # OMG UML class diagrams & rejected alternatives
│   ├── git-workflow-evidence.md     # Branching, accepted/revised PRs, merge conflict log
│   ├── learning-log-and-reflection.md # Learning log & 500–700 word CO4 reflection essay
│   └── report/                      # Compiled Lab 6 submission PDF
├── .github/workflows/ci.yml         # Backend coverage, frontend build/test, Selenium E2E
└── README.md
```

### Module Specifications & Design Patterns

#### Module 1: Slide Ingestion & Structure Parser (`backend/app/ingestion/`)
- **Responsibilities:** Parse uploaded lecture decks (`PDF`, `MD`, `TXT`) into ordered `SlideContent` objects; extract deterministic per-slide structural features (`title`, `word_count`, `bullet_count`, `formula_token_count`, `code_line_count`, `key_terms`, `is_boilerplate`).
- **Design Pattern — Adapter (Structural):**
  - `SlideSourceAdapter` ABC (`parse(raw_bytes: bytes, filename: str) -> ParsedDeck`).
  - Concrete adapters: `PdfSlideAdapter` (extracts pages via `pypdf`), `MarkdownSlideAdapter` (splits on `#`/`##` headings or `---` dividers), `TextSlideAdapter` (splits on `Slide N:` markers or double-newline sections), plus `get_slide_adapter(filename)`.
  - *Rejected alternative:* Branching `if ext == ".pdf"` parsing directly inside FastAPI routes, which mixes file I/O decoding with domain logic and prevents adding new formats cleanly.
- **Deterministic Rules (Layer 1 — Ingestion Hygiene):**
  - Enforce `<= 15 MB` upload size, supported extensions (`.pdf`, `.md`, `.txt`), and `>= 1` non-empty slide.
  - Reject scanned/image-only PDFs where all pages yield empty extracted text (`IngestionError` -> `HTTP 422`).
  - Detect boilerplate slides deterministically (matching title/outline/agenda/objectives/references/thank-you/questions patterns with low body content).

#### Module 2: Deterministic Rule & Time-Budget Engine (`backend/app/rules/`)
- **Responsibilities:** Assign each slide a deterministic `density_score` in `[0.0, 1.0]`, a `depth_tier` (`skip`, `skim`, `core`, `deep_dive`), and `recommended_minutes`, then group consecutive slides into ordered **Study Phases** fitted to `available_minutes` and `study_mode`.
- **Deterministic Rules (Layer 2 — Density, Depth & Budget Packing):**
  - **Density Score:** Weighted deterministic formula over normalized `word_count`, `bullet_count`, `formula_token_count`, `code_line_count`, and `syllabus_boost` from Module 3.
  - **Depth Classification:**
    - `skip` (`0 min`): `is_boilerplate` and `word_count < 35`.
    - `skim` (`2–4 min`): non-boilerplate with `density_score < 0.30`.
    - `core` (`5–10 min`): `0.30 <= density_score < 0.65`.
    - `deep_dive` (`11–20 min`): `density_score >= 0.65` (heavy math/code/definitions or strong syllabus match).
  - **Phase Grouping & Budget Fitting (`[Builder Call]` — strict budget feasibility):**
    - Group contiguous non-skip slides into thematic phases (`max_slides_per_phase = 5`, splitting at major density/topic shifts), preserving strict slide/prerequisite order.
    - Apply `StudyModeStrategy.concentration_power` to raw slide weights (`weight = (density_score + syllabus_boost) ** concentration_power`) so `Quick Cram` concentrates minutes on peak slides while `Deep Mastery` spreads time more evenly.
    - Enforce `sum(allocated_minutes) <= available_minutes` (`15..360`, default `60`) deterministically:
      1. First scale non-deferred slides proportionally toward `available_minutes`, respecting per-tier floors (`skim >= 1`, `core >= 3`, `deep_dive >= 6`).
      2. If floor sums still exceed `available_minutes`, iteratively mark the lowest-priority slide as `deferred=True` (`allocated_minutes=0`) in strict tier order: **`skim` first -> then `core` -> then `deep_dive`**, always keeping at least the top-priority slide active.
      3. If even a single top-priority slide's floor exceeds `available_minutes`, clamp it to `available_minutes`. Deferred slides remain visible in the Slide Depth Matrix and phase summary so nothing disappears.

#### Module 3: Cross-Slide & Syllabus RAG Indexer (`backend/app/retrieval/`)
- **Responsibilities:** Index all slides in the deck (plus optional `syllabus_text` lines/topics); compute per-slide syllabus relevance boost for Module 2; retrieve **cross-slide prerequisite links** (earlier slides defining terms used on later dense slides) and top supporting slides per phase.
- **Design Pattern — Strategy (Behavioral, Retrieval):**
  - `RetrievalStrategy` ABC (`name: str`, `score_syllabus_relevance(slides, syllabus_text) -> dict[int, float]`, `find_prerequisites(target_slide, candidate_earlier_slides, top_k=2) -> list[CrossReference]`).
  - Concrete strategies: `Bm25SlideRetrievalStrategy` and `HybridLexicalCharNgramStrategy` (pure Python/NumPy; zero GPU or external downloads).
  - *Rejected alternative:* Hardcoding a single keyword-overlap loop inside the phase builder.

#### Module 4: Phased Study Generator (`backend/app/generation/`)
- **Responsibilities:** Enrich each budgeted phase from Module 2 with concrete study guidance: `phase_title`, `concepts_to_study`, `what_to_focus`, `what_to_skim`, `prerequisite_links`, and `self_check_questions`.
- **Design Pattern — Strategy (Behavioral, Study Mode):**
  - `StudyModeStrategy` ABC (`mode: str`, `concentration_power: float`, `questions_per_phase: int`, `focus_instruction: str`, `defer_skim_below: float`).
  - Concrete strategies (`[Builder Call]`): `QuickCramStrategy` (`concentration_power=2.0`, aggressively defers low-density `skim` slides, `questions_per_phase=1`), `CtPrepStrategy` (`concentration_power=1.0`, balanced concepts + problem solving, `questions_per_phase=2`), `DeepMasteryStrategy` (`concentration_power=0.6`, retains context slides, `questions_per_phase=3`).
  - *Rejected alternative:* `if/elif` prompt construction and pacing overrides scattered across services.
- **Design Pattern — Adapter (Structural, LLM Synthesis):**
  - `StudySynthesizerAdapter` ABC (`synthesize_phase(phase_draft, slides, mode_strategy, cross_refs) -> PhaseContent`).
  - Concrete adapters: `GeminiStudySynthesizerAdapter` (uses `google-genai` `gemini-2.5-flash` with Pydantic `response_schema` when `GEMINI_API_KEY` is set, falling back cleanly on error), `GroundedLocalSynthesizerAdapter` (deterministic offline synthesizer extracting top key terms, formulas, representative sentences, and check questions directly from the indexed slides), and `MockStudySynthesizerAdapter` (for isolated unit tests).
- **Deterministic Rules (Layer 3 — Output Grounding Validator):**
  - Ensure `StudySynthesizerAdapter` output never overrides Module 2's deterministic `slide_numbers`, `depth_tier`, or `allocated_minutes`, and guarantee non-empty `concepts_to_study`, `what_to_focus`, and exact `questions_per_phase` count.

#### Module 5: Study Workspace, Progress & Exporter (`backend/app/workspace/`, `backend/app/reporting/`)
- **Persistence (`StudyRepository` ABC + `SqliteStudyRepository` + `InMemoryStudyRepository`):**
  - Persists `study_plans` (including serialized `parsed_deck_json` and `syllabus_text` so `rebudget` works without re-uploading), `study_phases` (`completed`, `confidence_rating` `1..5`), `slide_analyses`, and `activity_logs` in SQLite.
  - `[Builder Call]`: In `POST /api/plans/{plan_id}/rebudget`, changing only `available_minutes` runs Module 2 deterministically (`< 5 ms`, no LLM call); changing `study_mode` re-runs Module 2 + Module 4 (`StudySynthesizerAdapter`) to update `focus_instruction` and `questions_per_phase`, rebuilding phases cleanly and logging the re-budget event.
- **Design Pattern — Observer (Behavioral):**
  - `ProgressSubject` notifies observers whenever a student updates a phase (`completed` or `confidence_rating`):
    - `PlanProgressObserver`: updates plan completion %, remaining minutes, and flags low-confidence (`<= 2`) phases for review.
    - `StudyLogObserver`: records timestamped study events in `StudyRepository`.
  - *Rejected alternative:* Coupling phase-completion SQL updates and audit logging directly inside API route handlers.
- **Design Pattern — Factory Method (Creational):**
  - `PlanExporterFactory.create(fmt: str) -> StudyPlanExporter` returning `MarkdownPlanExporter`, `JsonPlanExporter`, or `IcsCalendarExporter` (generates `.ics` calendar events per phase).
  - *Rejected alternative:* Instantiating exporter classes with conditional branches inside FastAPI endpoints.

---

## 6. API & OpenAPI Contract (Self-Directed SE Tool)

FastAPI exposes **Swagger UI (`/docs`)** and **OpenAPI 3.1 (`/openapi.json`)** backed by strict Pydantic v2 schemas, verified by automated OpenAPI contract tests:
- `GET /api/health` — liveness, DB check, active synthesizer mode (`gemini` vs `offline_grounded`)
- `POST /api/plans/generate` — multipart upload (`file` or `sample_id`) + optional `syllabus_text`, `available_minutes`, `study_mode`, `retrieval_strategy` -> parses slides + runs RAG + rules + synthesizer -> saves & returns full `StudyPlanResponse`
- `GET /api/plans` & `GET /api/plans/{plan_id}` & `DELETE /api/plans/{plan_id}`
- `POST /api/plans/{plan_id}/rebudget` — recomputes phases/minutes for a new `available_minutes` or `study_mode` from stored slides without re-uploading
- `PATCH /api/plans/{plan_id}/phases/{phase_id}` — update `completed: bool` and/or `confidence_rating: int` (`1..5`) -> triggers `ProgressSubject` observers
- `GET /api/plans/{plan_id}/export?format=markdown|json|ics` — download formatted study plan or `.ics` schedule
- `GET /api/activity` — list study progress log events

---

## 7. Frontend SPA Design (`frontend/`)

React + TypeScript + Vite SPA with stable `data-testid` attributes for Selenium:
1. **Deck Upload & Budget Controls:** Upload `.pdf`/`.md`/`.txt` OR click one-click built-in demo deck (*Adversarial Search & Game AI — 18 Slides*), paste optional syllabus/CT topics, set **Available Minutes** slider (`15..240`), and choose **Study Mode** (`Quick Cram`, `CT Prep`, `Deep Mastery`).
2. **Summary & Progress Header:** Total slides, skipped/skimmed count, total allocated minutes vs. budget, completion %, and remaining study minutes.
3. **Phased Study Timeline:** Ordered Phase cards showing slide range, allocated minutes, `What to Study` concept chips, `What to Focus On` / `What to Skim`, clickable cross-slide prerequisite links, expandable self-check questions, completion checkbox, and confidence rating (`1..5`).
4. **Slide-by-Slide Depth Matrix:** Filterable table/grid of every slide with `Skip` / `Skim` / `Core` / `Deep Dive` badge, minute allocation, density breakdown (words/formulas/code), and syllabus-match indicator.
5. **Live Re-Budget & Export Panel:** Instant re-budget controls and live preview + download for `Markdown`, `JSON`, and `.ics` calendar export.

---

## 8. Verification, CI, GitHub Workflow & Academic Deliverables

- **Backend TDD (`pytest` + `pytest-cov`):** `>= 85%` line coverage across all 5 modules, deterministic rules, all 4 GoF patterns, mocked `StudyRepository` & `StudySynthesizerAdapter`, `SqliteStudyRepository`, and `/openapi.json` contract tests.
- **Frontend Verification (`tsc --noEmit`, `vitest`):** Strict type-checking and mocked `fetch` component tests across upload, phase timeline, re-budgeting, progress toggle, and export.
- **Selenium E2E (`e2e/test_slide_pilot_e2e.py`):** Boots single FastAPI server serving `frontend/dist` + temp SQLite DB; drives headless Chromium through loading the demo lecture deck + syllabus topic -> verifying phases & slide depth badges -> re-budgeting minutes -> marking Phase 1 complete & low confidence -> exporting `.ics` / Markdown.
- **GitHub Actions CI (`.github/workflows/ci.yml`):** Runs backend `pytest --cov`, frontend `tsc` + `vitest` + `npm run build`, and headless Selenium E2E on `push` and `pull_request`.
- **GitHub Branch, PR & Merge Conflict Workflow (new `md-abdullah-al-ahad/slide-pilot` repo once approved):**
  - `feat/slide-ingestion` -> PR #1 (accepted)
  - `feat/rules-and-rag` -> PR #2 (revised after review comment/fix, then merged)
  - `feat/study-generation` & `feat/workspace-reporting` -> both touch shared `backend/app/registry.py` to create and resolve a documented merge conflict
  - `feat/api-openapi`, `feat/frontend-ui`, `feat/e2e-ci`, `docs/lab6-deliverables` -> remaining PRs + SRS/process model, UI mockup, OMG UML SVGs + rejected alternatives, coverage summary, Git workflow evidence, learning log, 500–700 word reflection essay, and compiled Typst PDF report.
