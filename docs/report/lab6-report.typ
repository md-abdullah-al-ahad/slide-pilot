#set document(
  title: "CSE 3206 Lab 6 Report — SlidePilot",
  author: "Md. Abdullah Al Ahad",
)

#set page(
  paper: "a4",
  margin: (x: 22mm, y: 22mm),
  footer: context {
    set text(9pt, fill: rgb("#333333"))
    line(length: 100%, stroke: 0.4pt + rgb("#94a3b8"))
    v(-4pt)
    [https://github.com/md-abdullah-al-ahad/slide-pilot]
    h(1fr)
    [Page #counter(page).display("1 of 1", both: true)]
  },
)

#set text(font: ("Times New Roman", "Liberation Serif"), size: 12pt, fill: rgb("#000000"))
#set par(justify: true, leading: 0.65em)
#set heading(numbering: "1.")
#show raw.where(block: false): set text(font: ("Times New Roman", "Liberation Serif"), size: 12pt)
#show raw.where(block: true): set text(font: "DejaVu Sans Mono", size: 7.8pt)
#show table: it => {
  set text(size: 9.5pt)
  show raw: set text(font: ("Times New Roman", "Liberation Serif"), size: 9.5pt)
  it
}

#show heading.where(level: 1): it => {
  v(0.7em)
  text(size: 14pt, weight: "bold", fill: rgb("#000000"), it)
  v(0.3em)
}

#show heading.where(level: 2): it => {
  v(0.5em)
  text(size: 13pt, weight: "bold", fill: rgb("#000000"), it)
  v(0.22em)
}

#show heading.where(level: 3): it => {
  v(0.35em)
  text(size: 12pt, weight: "bold", fill: rgb("#000000"), it)
  v(0.18em)
}

#let styled-figure(img-path, cap, width: 100%) = figure(
  box(
    stroke: 0.6pt + rgb("#cbd5e1"),
    radius: 3pt,
    clip: true,
    image(img-path, width: width),
  ),
  caption: text(size: 12pt, fill: rgb("#000000"), style: "normal", cap),
)

= Problem Statement & Overview

University students preparing for class tests and semester finals commonly face 30–60 slide lecture PDFs and multi-year past question papers with uneven information density. Linear reading wastes limited study minutes on title, outline, and transition slides while leaving insufficient time for dense algorithmic or mathematical derivations. *SlidePilot* is a persistent, modular web application that converts lecture decks (`.pdf`, `.md`, `.txt`), syllabi, and historical question papers into structured, time-budgeted preparation workflows:

- *CT Preparation:* Deterministic per-slide density scoring (`Skip`, `Skim`, `Core`, `Deep Dive`), cross-slide/syllabus RAG prerequisite linking, strict minute-budget phase packing (`15..360` minutes), mode-aware synthesis (`Quick Cram`, `CT Prep`, `Deep Mastery`), confidence tracking, and `.md`/`.json`/`.ics` export.
- *Course Library & Background Worker:* Shared SQLite + SHA-256 content-addressed storage with a lease-based extraction worker (`app.workspace.worker`) and local OCR/text extraction.
- *Final Exam Intelligence, Study Roadmap & Exam Simulation:* Syllabus coverage mapping, recurring past-paper trend analysis, searchable question bank with source evidence, constrained daily study roadmaps with versioned replanning, and validated historical/AI-grounded mock examinations with timed simulation and post-exam review.

= Software Process Model, Requirements & UI Prototype

== Chosen Process Model
SlidePilot followed an *Iterative and Incremental Agile* process across vertical deliverable slices: four initial CT Preparation increments (ingestion & hygiene rules; deterministic density/budget engine & RAG; study synthesis, SQLite persistence, observers & exporters; FastAPI OpenAPI, React SPA, Selenium E2E & CI), followed by four Final Exam Preparation expansion increments (course library, exam intelligence, study roadmap, mock simulation) and a Tailwind v4 + Radix/shadcn UI rebuild. Incremental TDD caught budget-packing and schema mismatches early without delaying integration. A *Waterfall* model was rejected because postponing API, TypeScript client, and browser integration until the end hides contract and state-transition defects until late in the cycle.

== Key Functional, Non-Functional Requirements & User Stories
- *FR-01 / FR-02 (Ingestion & Hygiene):* Parse `.pdf`, `.md`, and `.txt` decks (`<= 15 MB`) via `SlideSourceAdapter`; reject empty, unsupported, or zero-text scanned PDFs with `HTTP 422`.
- *FR-03 / FR-04 (Features & RAG):* Extract deterministic per-slide structural counts (words, bullets, formulas, code lines, boilerplate markers) and score syllabus relevance plus earlier-slide `CrossReference` links.
- *FR-05 / FR-06 (Classification & Packing):* Classify slides (`skip`, `skim`, `core`, `deep_dive`) and fit ordered phases strictly within `available_minutes` using `skim -> core -> deep_dive` deferral under tight budgets.
- *FR-07 / FR-08 (Synthesis & Re-Budgeting):* Generate mode-aware study guidance via `google-genai` (`gemini-2.5-flash` default; verified with `gemini-3.8-flash`) or deterministic offline fallback, with instant re-budgeting from persisted decks.
- *FR-09 / FR-10 (Persistence & Export):* Persist phase completion, `1..5` confidence ratings, courses, extracted pages, roadmaps, and exam sessions in SQLite; export plans and roadmaps as Markdown, JSON, or `.ics` calendars.
- *FR-11 / FR-12 (Final Exam & Simulation):* Map syllabus topics against past papers, schedule constrained daily tasks, validate mock exam blueprints and marks invariants, and track timed practice sessions.
- *NFR-01 / NFR-02 / NFR-03:* Run all unit, API, and Selenium tests 100% offline on CPU (`>= 85%` coverage), complete same-mode re-budgeting in `< 50 ms`, and keep all 33 REST endpoints documented via OpenAPI 3.1.
- *User Stories:* As a student with 20 minutes before a class test (`US-01`), I want boilerplate skipped and low-yield slides deferred; as a student studying dense algorithms (`US-02`), I want earlier prerequisite slide links; as a student tracking weak topics (`US-03`), I want low-confidence (`<= 2`) flags and `.ics` calendar exports (`US-04`); as a final-exam candidate (`US-05`), I want past-paper topic trends, a daily roadmap, and blueprint-validated mock exams.

#pagebreak()

== UI Prototype & Implemented Screens

#block(
  stroke: 0.5pt + rgb("#999999"),
  radius: 2pt,
  inset: 7pt,
  width: 100%,
  text(size: 7.8pt, font: "DejaVu Sans Mono")[
```
+-------------------------------------------------------------------------------+
| SlidePilot | [Course Selector v]       [Saved Plans]  [Adjust Time]  [Export] |
+--------------------+----------------------------------------------------------+
| My Courses         | Lecture 11: Adversarial Search (60/60 min | 12/15 slides)|
| CT Preparation     | [Study phases]  [Slide depth matrix]                     |
| Final Exam Prep    |----------------------------------------------------------+
|  - Overview        | Phase 2 (Slides 6-9 | 25 min | Core/Deep Dive)           |
|  - Documents       | Concepts: Minimax, Alpha-Beta, Pruning                   |
|  - Exam Intell.    | Focus: Trace backup rule and O(b^m) complexity.          |
|  - Study Roadmap   | [x] Completed  Confidence: [2 - Low] -> [Needs review]   |
+--------------------+----------------------------------------------------------+
```
  ]
)

#v(4pt)
#grid(
  columns: (1fr, 1fr),
  gutter: 8pt,
  styled-figure("/report/screenshots/ui-course-overview.png", [Course workspace overview (My Courses and material readiness).]),
  styled-figure("/report/screenshots/ui-ct-study-phases.png", [CT Preparation phased study plan (60/60 min fitted budget).]),
  styled-figure("/report/screenshots/ui-ct-depth-matrix.png", [Deterministic Slide depth matrix (Skip, Skim, Core, Deep Dive).]),
  styled-figure("/report/screenshots/ui-final-exam-patterns.png", [Final Exam Intelligence (Exam patterns and year-by-year marks).]),
  styled-figure("/report/screenshots/ui-study-roadmap.png", [Personalized Study Roadmap with depth and source citations.]),
  styled-figure("/report/screenshots/ui-exam-session.png", [Timed Exam Practice simulation enforcing section rules.]),
)

#pagebreak()

= Architecture, UML Class Diagram & Design Patterns

#figure(
  image("/uml/architecture-class-diagram.svg", width: 92%),
  caption: text(size: 12pt, fill: rgb("#000000"), style: "normal")[UML Class Diagram covering SlidePilot's core modules and 4 GoF design patterns across all 3 categories.],
)

#v(3pt)
#table(
  columns: (1.55fr, 0.85fr, 1.75fr, 1.55fr),
  inset: 5pt,
  stroke: 0.5pt + rgb("#000000"),
  table.header(
    [*Pattern*],
    [*Category*],
    [*Problem Solved*],
    [*Rejected Alternative*],
  ),
  [*Adapter* \ `SlideSourceAdapter`, \ `StudySynthesizerAdapter`], [Structural], [Normalizes `.pdf`/`.md`/`.txt` inputs and isolates `pypdf` and `google-genai` behind mockable boundaries for offline CI.], [Inline `if ext == ".pdf"` branches and direct Gemini SDK calls inside FastAPI route handlers.],
  [*Strategy* \ `RetrievalStrategy`, \ `StudyModeStrategy`], [Behavioral], [Swaps BM25/Hybrid RAG scoring and QuickCram/CT/DeepMastery pacing modes at runtime without modifying `pack_phases`.], [Flag-driven `if/elif` chains inside the deterministic budget packer and synthesizer.],
  [*Factory Method* \ `PlanExporterFactory`], [Creational], [Centralizes Markdown, JSON, and RFC-5545 `.ics` exporter instantiation and MIME headers behind `create(fmt)`.], [Conditional exporter construction switches directly inside the export API endpoint.],
  [*Observer* \ `ProgressSubject`, \ `PlanProgressObserver`, \ `StudyLogObserver`], [Behavioral], [Decouples phase progress updates (`PATCH`) from completion-percentage metrics and SQLite audit logging.], [Hardcoding summary recalculation and audit SQL inserts inside `update_phase` in the repository.],
)

= Software Testing, Mocks, Coverage & CI Summary

All automated suites follow TDD and run 100% offline on CPU using test doubles (`MockStudySynthesizerAdapter`, `GroundedLocalSynthesizerAdapter`, `InMemoryStudyRepository`, and `pytest` `monkeypatch` isolation):

- *Backend Unit, Mock & OpenAPI Contract Tests (`pytest -W error --cov=app`):* *65 passed in 3.32s* with *89% total statement coverage* across 5,310 statements (zero warnings; exceeds the `>= 85%` CI gate).
- *Frontend Verification (`tsc --noEmit`, `eslint`, `prettier --check`, `vitest --run`, `vite build`):* Zero TypeScript, lint, or formatting errors; *13/13 Vitest tests across 4 files passed*; production SPA bundle built cleanly.
- *Headless Chromium Selenium E2E (`e2e/`):* *10/10 browser tests across 4 files passed in 91.69s*, exercising CT Preparation, Document Library upload/polling/isolation, Final Exam evidence review, Study Roadmap replanning/exports, and timed Mock Exam simulation.
- *GitHub Actions CI (`.github/workflows/ci.yml`):* Runs backend coverage (`--cov-fail-under=85`), frontend typecheck/lint/format/Vitest/build, and all 10 Selenium E2E workflows on every push and PR to `main` (Run `#46185477993` passed in `2m 48s`).

#v(3pt)
#table(
  columns: (1.6fr, 0.65fr, 0.65fr, 2.3fr),
  inset: 4.8pt,
  stroke: 0.5pt + rgb("#000000"),
  table.header(
    [*Module / Package*],
    [*Stmts*],
    [*Cover*],
    [*Verification Scope*],
  ),
  [`app/ingestion/adapters.py`], [170], [95%], [PDF/MD/TXT parsing, structural feature counts, 15 MB & zero-text guards],
  [`app/rules/engine.py`], [126], [97%], [Density tiers, minute packing, #box[`skim -> core -> deep_dive`] deferral],
  [`app/retrieval/rag.py`], [147], [94%], [BM25 & hybrid char n-gram syllabus scoring, prerequisite links],
  [`app/generation/synthesizer.py`], [134], [98%], [Mode strategies, mocked Gemini adapter, grounded fallback, validator],
  [`app/workspace/` (`repository`, `observers`, `library`)], [348], [96%], [SQLite persistence, observer metrics/logs, durable extraction queue],
  [`app/reporting/` (`exporters`, `roadmap_export`)], [140], [96%], [Markdown, JSON, and RFC-5545 `.ics` calendar exports],
  [`app/final_exam/`, `preparation/`, `simulation/`], [2,796], [86%], [Syllabus mapping, scheduler replanning, blueprint/mock validation & review],
  [`app/api/`, `service.py`, `main.py`, `env.py`], [515], [91%], [33 FastAPI OpenAPI routes, Pydantic contracts, `422`/`404`/`409` handling],
)

= Self-Directed Tool Beyond Syllabus: Swagger / OpenAPI 3.1

Beyond the sessional syllabus, *Swagger / OpenAPI 3.1* was selected as the self-directed API engineering and contract verification tool. FastAPI derives `/openapi.json` and interactive Swagger UI (`/docs`) directly from Pydantic v2 request/response models in `backend/app/api/schemas.py` and the feature routers (`routes.py`, `courses.py`, `final_exam.py`, `preparation.py`, `simulation.py`), exposing *33 documented endpoints*. Automated contract tests (`tests/test_api_and_openapi.py` and schema checks) verify routes, status codes, and response models in CI.

- *Comparison with Alternative:* Maintaining a separate manual API specification (e.g., handwritten Markdown tables or unlinked Postman collections) drifts out of sync whenever endpoints or fields evolve. Schema-driven OpenAPI 3.1 makes runtime validation and interactive documentation share a single source of truth.

#styled-figure("/report/screenshots/swagger-openapi-docs.png", [Interactive Swagger UI (/docs) generated from FastAPI OpenAPI 3.1 schemas.], width: 74%)

= Configuration Management & Git/GitHub Workflow Evidence

Development on `https://github.com/md-abdullah-al-ahad/slide-pilot` followed feature-branch isolation (`feat/...`, `redesign/...`, `frontend/...`), pull requests with review revisions, merge conflict resolution, and CI gating across *9 merged PRs*:

1. *PR `#1` (`feat/core-engine`, accepted -> `62b25ec`):* Modules 2–5 (`rules`, `retrieval`, `generation`, `workspace`, `reporting`) and TDD unit suites.
2. *PR `#2` (`feat/api-and-frontend`, reviewed & revised -> `94ad548`):* Initial PR (`2ebbb32`) received review feedback requesting explicit `422` invalid `study_mode` / unknown `sample_id` and `404` missing-export assertions; revision commit `db447f1` added those contract tests before merge.
3. *PR `#3` (`feat/e2e-and-ci`, accepted -> `aa0f7cd`):* Headless Selenium E2E suite and `.github/workflows/ci.yml`.
4. *PR `#4` (`feat/lab6-docs`, merge conflict resolved -> `098e16b`):* Branched from `94ad548` concurrently with PR `#3`; merging `main` (`aa0f7cd`) into `feat/lab6-docs` triggered `CONFLICT (content): Merge conflict in README.md` (`472afb1`), resolved manually by preserving `HEAD`'s architecture/setup sections while integrating `main`'s Verification & CI section (documented in `docs/git-workflow-evidence.md`).
5. *PRs `#5`–`#9` (`37b119e`..`ee82254`):* Added Course Library (`#5`), Final Exam Intelligence & Study Roadmap (`#6`), Exam Simulation & Mock Validation (`#7`), and Tailwind v4 / Radix UI frontend rebuild (`#8`–`#9`), verified green in GitHub Actions Run `#46185477993` (`2m 48s`).

#grid(
  columns: (1fr, 1fr),
  gutter: 8pt,
  styled-figure("/report/screenshots/github-repo-web.png", [Public GitHub repository home (main, README, and modules).]),
  styled-figure("/report/screenshots/github-prs-web.png", [Pull requests (#1–#9) merged into main with CI status checks.]),
  styled-figure("/report/screenshots/github-pr2-review-web.png", [PR #2 review comment requesting revision and follow-up commit db447f1.]),
  styled-figure("/report/screenshots/github-conflict-commit-web.png", [Merge commit 472afb1 resolving README.md conflict (feat/lab6-docs and main).]),
)

#v(6pt)
#grid(
  columns: (1fr, 1fr),
  gutter: 8pt,
  styled-figure("/report/screenshots/git-branch-graph.png", [Git log graph and feature branch topology.], width: 92%),
  styled-figure("/report/screenshots/github-actions-web.png", [Passing GitHub Actions SlidePilot CI workflow (#16, verify 2m 44s).]),
)

= Learning Log & Reflection Essay (CO4, PO12)

== Structured Learning Log

#table(
  columns: (0.7fr, 1.35fr, 2.05fr, 1.5fr),
  inset: 4.5pt,
  stroke: 0.5pt + rgb("#000000"),
  table.header(
    [*Date*],
    [*Skill / Tool Explored*],
    [*Application in SlidePilot*],
    [*Resource Evaluation*],
  ),
  [Nov 2026], [*FastAPI + OpenAPI 3.1* (Self-Directed)], [Defined Pydantic v2 contracts across 33 REST endpoints, Swagger UI `/docs`, and `/openapi.json` pytest assertions.], [Official FastAPI & OpenAPI 3.1 docs: concise, accurate, directly runnable with `TestClient`.],
  [Nov 2026], [*Hybrid RAG (BM25 + Char N-Gram)*], [Built pure Python/NumPy retrieval strategies to boost syllabus-matched slides and link earlier prerequisites offline.], [IR textbook BM25 formulation and Python reference notes: easy to verify with unit tests.],
  [Nov 2026], [*Google GenAI (`google-genai`)*], [Integrated Gemini (`gemini-2.5-flash` default, verified with `gemini-3.8-flash`) behind adapters with deterministic offline fallbacks.], [Official SDK docs: clean schema binding, though requiring fallbacks for offline CI and `503`/`504` spikes.],
  [Nov 2026], [*Selenium 4 E2E & GitHub Actions CI*], [Automated 10 full browser journeys against FastAPI + built Vite bundle in CI.], [Selenium 4 & Actions docs: `Selenium Manager` helped, though React transitions needed explicit `WebDriverWait` guards.],
)

== Reflection Essay

=== Technical Decisions and Architectural Rationale
Building SlidePilot taught me how to separate deterministic software engineering guarantees from probabilistic LLM synthesis. Early in the project, I considered passing an entire lecture PDF straight to a language model and asking for a study guide. However, an unconstrained LLM regularly invents arbitrary time estimates, assigns equal attention to title or outline slides, and loses track of strict minute limits. To solve that problem, I moved all structural counting (words, bullets, equations, code lines, and boilerplate detection), cross-slide prerequisite retrieval, and time-budget packing into deterministic Python modules before the synthesis step ever runs. Using the Adapter, Strategy, Factory Method, and Observer patterns kept every external dependency (including PDF extraction, `google-genai`, and SQLite persistence) behind narrow interfaces so our unit tests and continuous integration pipeline run completely offline in seconds. When SlidePilot later expanded from CT Preparation into a full course workspace with Final Exam intelligence, personalized study roadmaps, and mock exam validation, those same boundaries let us add new modules without breaking existing CT routes or contracts. Choosing Swagger and OpenAPI 3.1 as my self-directed tool beyond the sessional syllabus also proved valuable: writing strict Pydantic schemas forced me to keep API contracts clean across all 33 endpoints shared between the FastAPI backend and the TypeScript frontend.

=== Challenges Faced and How They Were Resolved
Three concrete engineering challenges shaped the final system. First, during tight study-budget testing (such as fitting a 15-slide AI deck into a 15-minute cram window), the sum of minimum per-tier time floors exceeded the total available budget. I resolved this by implementing a deterministic priority-deferral loop that defers lowest-priority `skim` slides first, followed by `core` and lower-priority `deep_dive` slides, while keeping the highest-priority slide active and preserving visibility of deferred slides in the UI matrix. Second, SQLite connection handling initially emitted Python `ResourceWarning` messages because `with sqlite3.connect(...)` commits transactions without closing the underlying connection handle; wrapping connections in a `@contextmanager` with `finally: conn.close()` fixed the leak under strict `-W error` test runs. Third, automating React controlled inputs and multi-tab transitions inside headless Selenium exposed stale-element and click-interception flakes, which required explicit `WebDriverWait` wrappers, `StaleElementReferenceException` retries, and synthetic DOM event dispatching rather than brittle sleeps.

=== Honest Evaluation of Learning Resources
The official FastAPI documentation and OpenAPI specification were the strongest resources I used: their Pydantic v2 schema examples translated directly into working routes and automated `/openapi.json` contract tests without guesswork. By contrast, many online RAG tutorials relied on heavy wrapper frameworks and cloud-only vector databases that hid retrieval scoring and complicated offline testing. Implementing BM25 and character n-gram similarity directly in small, well-tested Python functions gave me far better control and made debugging cross-slide prerequisite links straightforward. Similarly, the Selenium 4 documentation on headless Chromium and `WebDriverWait` prevented flaky `sleep`-based tests, though real browser debugging was still necessary to stabilize React UI transitions and controlled inputs cleanly.

=== Next-Skill Plan
From the lessons in this project, my next learning goal is mastering end-to-end RAG evaluation and structured LLM testing using frameworks like Ragas alongside distributed task queues (such as Celery with Redis) for multi-user document ingestion. In SlidePilot, deterministic rules protected time budgets and exam-blueprint marks, and the local SQLite lease worker handled background PDF extraction reliably for a single user, but evaluating whether retrieved prerequisite links and generated self-check questions actually improve student recall still relied on manual inspection. Learning quantitative retrieval-faithfulness metrics and scalable task queues will let me evolve SlidePilot's local pipeline into a multi-user platform with measurable educational quality.
