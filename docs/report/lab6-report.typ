#set page(
  paper: "a4",
  margin: (x: 22mm, y: 22mm),
  numbering: "1",
)
#set text(font: ("Times New Roman", "Liberation Serif"), size: 10.5pt, fill: rgb("#0f172a"))
#set par(justify: true, leading: 0.62em)
#set heading(numbering: "1.")

#show heading.where(level: 1): it => {
  v(0.8em)
  text(size: 13pt, weight: "bold", it)
  v(0.35em)
}

#show heading.where(level: 2): it => {
  v(0.55em)
  text(size: 11pt, weight: "bold", it)
  v(0.25em)
}

#align(center)[
  #text(size: 11pt, weight: "bold")[Rajshahi University of Engineering & Technology] \
  #text(size: 10.5pt)[Department of Computer Science & Engineering] \
  #v(0.4em)
  #text(size: 14pt, weight: "bold")[CSE 3206 – Software Engineering Sessional (22 Series)] \
  #text(size: 12pt, weight: "bold")[Lab 6 Open-Ended Project & Reflection Report (CO4, PO12)] \
  #v(0.5em)
  #text(size: 10pt)[
    *Project Title:* SlidePilot — RAG-Powered Phased Lecture Study Planner \
    *Submitted By:* Md. Abdullah Al Ahad (Roll: 2203133, Section: C) \
    *Instructor:* Farjana Parvin, Assistant Professor, Dept. of CSE, RUET \
    *Date:* 27 November 2026
  ]
]

#line(length: 100%, stroke: 0.8pt + rgb("#cbd5e1"))

= Problem Statement & Overview

University students preparing for class tests and semester finals commonly face 30–60 slide lecture PDFs with uneven information density. Linear reading wastes study minutes on title, outline, and thank-you slides while leaving insufficient time for dense algorithmic or mathematical derivations. *SlidePilot* converts lecture slide decks (`.pdf`, `.md`, `.txt`) and optional syllabus/exam topics into a phased, time-budgeted study plan that answers three concrete questions: _what to study_ (ordered slide phases), _which concepts to study_ (key terms, formulas, and cross-slide prerequisite links via RAG), and _how much to study per slide_ (`Skip`, `Skim`, `Core`, or `Deep Dive` tiers fitted to the user's available minutes).

= Software Process Model & Requirements

== Chosen Process Model
SlidePilot followed an *Iterative and Incremental Agile* process across four vertical increments: (1) slide ingestion and hygiene rules, (2) deterministic density/budget engine and RAG retrieval, (3) study synthesis, SQLite persistence, observers, and exporters, and (4) FastAPI OpenAPI layer, React/TypeScript SPA, headless Selenium E2E, and GitHub Actions CI. Incremental TDD caught budget-packing edge cases early without delaying integration. A pure Waterfall model was rejected because postponing API/UI integration until the end risks late schema mismatches between Python and TypeScript.

== Key Functional & Non-Functional Requirements
- *FR-01 / FR-02:* Parse `.pdf`, `.md`, and `.txt` decks (`<= 15 MB`) and reject empty, unsupported, or zero-text scanned PDFs (`HTTP 422`).
- *FR-03 / FR-04:* Extract deterministic per-slide structural metrics (words, bullets, formulas, code lines, boilerplate flags) and score syllabus relevance plus earlier-slide prerequisite links.
- *FR-05 / FR-06:* Classify slides (`skip`, `skim`, `core`, `deep_dive`) and fit ordered phases strictly within `available_minutes` (`15..360`).
- *FR-07 / FR-08:* Synthesize mode-aware guidance (`quick_cram`, `ct_prep`, `deep_mastery`) via `google-genai` or offline grounded fallback, with live re-budgeting from persisted decks.
- *FR-09 / FR-10:* Persist phase completion and `1..5` confidence ratings in SQLite and export plans as Markdown, JSON, or `.ics` calendar schedules.
- *NFR-01 / NFR-02:* Run all unit, API, and Selenium E2E tests 100% offline on CPU with `>= 85%` backend line coverage.

= Architecture, UML Class Diagram & Design Patterns

#figure(
  image("/uml/architecture-class-diagram.svg", width: 100%),
  caption: [UML Class Diagram covering SlidePilot's 5 modules and 4 GoF design patterns.],
)

#table(
  columns: (1.4fr, 1.0fr, 1.7fr, 1.5fr),
  inset: 6pt,
  stroke: 0.6pt + rgb("#94a3b8"),
  [*Pattern*], [*Category*], [*Problem Solved*], [*Rejected Alternative*],
  [Slide Source & Synthesizer Adapters], [Structural (Adapter)], [Normalizes PDF/MD/TXT inputs and isolates `pypdf` / `google-genai` behind mockable boundaries.], [Inline `if ext == ".pdf"` and direct SDK calls inside FastAPI route handlers.],
  [Retrieval & Study Mode Strategies], [Behavioral (Strategy)], [Swaps BM25/Hybrid RAG scoring and Cram/CT/Deep pacing modes cleanly at runtime.], [Flag-driven `if/elif` chains inside the budget packer and generator.],
  [Plan Exporter Factory], [Creational (Factory Method)], [Centralizes Markdown, JSON, and `.ics` exporter instantiation and MIME headers.], [Conditional class construction inside export API routes.],
  [Progress Subject & Observers], [Behavioral (Observer)], [Decouples phase progress updates from completion-percentage metrics and SQLite audit logging.], [Hardcoding summary math and log SQL inserts inside `update_phase`.],
)

= Verification, Test Coverage & CI Summary

All tests run cleanly offline on CPU with zero external API keys:
- *Backend Unit, Mock & OpenAPI Contract Tests (`pytest -W error --cov=app`):* *23 passed in 0.66s* with *93% total statement coverage* (zero warnings). Modules covered: `ingestion/adapters.py` (94%), `rules/engine.py` (97%), `retrieval/rag.py` (94%), `generation/synthesizer.py` (88%), `workspace/repository.py` (93%), `workspace/observers.py` (97%), `reporting/exporters.py` (97%), `service.py` (93%), `api/routes.py` (82%).
- *Frontend Verification (`npx tsc --noEmit`, `vitest`, `vite build`):* Zero TypeScript errors, *1/1 Vitest integration test passed*, production bundle built cleanly.
- *End-to-End Browser Verification (`e2e/test_slide_pilot_e2e.py`):* *1/1 headless Chromium Selenium test passed in 3.27s*, verifying demo load -> slide depth matrix (`skip` / `deep_dive`) -> 20-minute `quick_cram` re-budget -> phase completion + confidence `2/5` (`Needs Review` badge) -> `.ics` calendar export preview.
- *GitHub Actions CI (`.github/workflows/ci.yml`):* Automated pipeline running backend coverage (`--cov-fail-under=85`), frontend build/tests, and headless Selenium E2E on every push and pull request.

= Self-Directed Tool: Swagger / OpenAPI 3.1

Beyond the sessional syllabus, *Swagger / OpenAPI 3.1* was adopted as the API design and verification tool. FastAPI derives `/openapi.json` and interactive Swagger UI (`/docs`) directly from Pydantic v2 schemas in `backend/app/api/schemas.py`. An automated contract test (`tests/test_api_and_openapi.py`) verifies that every required endpoint and response model stays synchronized with the schema. Compared to maintaining separate manual API docs (which quickly go stale), schema-driven OpenAPI guarantees documentation and runtime validation share a single source of truth.

= Git Workflow Summary

Development on `https://github.com/md-abdullah-al-ahad/slide-pilot` followed feature branching, pull requests, and CI verification:
1. `main` base (`abdb331`): Project scaffold, domain models, demo fixtures, and Module 1 ingestion (`Adapter`).
2. *PR #1 (`feat/core-engine`, accepted -> `62b25ec`):* Modules 2–5 (`rules`, `retrieval`, `generation`, `workspace`, `reporting`).
3. *PR #2 (`feat/api-and-frontend`, reviewed & revised -> `94ad548`):* Initial PR (`2ebbb32`) received review feedback requesting explicit `422` invalid `study_mode`/unknown `sample_id` and `404` export checks; revision commit `db447f1` added those assertions before merge.
4. *PR #3 (`feat/e2e-and-ci`, accepted -> `aa0f7cd`):* Headless Selenium E2E + `.github/workflows/ci.yml`; GitHub Actions `SlidePilot CI/verify` passed in 42s.
5. *PR #4 (`feat/lab6-docs`, merge conflict resolved):* Branched from `94ad548` alongside PR #3; merging `main` into `feat/lab6-docs` triggered `CONFLICT (content): Merge conflict in README.md`, resolved manually by combining `HEAD`'s architecture/setup sections with `main`'s Verification & CI section (documented in `docs/git-workflow-evidence.md`).

= Learning Log & Reflection Essay (CO4, PO12)

== Structured Learning Log
- *FastAPI + OpenAPI 3.1 (Self-Directed Tool):* Authored strict Pydantic v2 contracts and verified `/docs` + `/openapi.json` automatically in `pytest`.
- *Hybrid BM25 & Char N-Gram RAG:* Implemented pure Python retrieval strategies for syllabus boosting and earlier-slide prerequisite discovery.
- *Google GenAI Structured Output (`google-genai`):* Integrated `gemini-2.5-flash` with `response_schema` behind an adapter with deterministic offline fallback.
- *Selenium 4 Headless E2E & GitHub Actions CI:* Automated real browser testing against a single FastAPI + built Vite bundle.

== Reflection Essay

=== Technical Decisions and Architectural Rationale
Building SlidePilot taught me how to separate deterministic software engineering guarantees from probabilistic LLM synthesis. Early in the project, I considered passing an entire lecture PDF straight to a language model and asking for a study guide. However, an unconstrained LLM regularly invents arbitrary time estimates, assigns equal attention to title or outline slides, and loses track of strict minute limits. To solve that problem, I moved all structural counting (words, bullets, equations, code lines, and boilerplate detection), cross-slide prerequisite retrieval, and time-budget packing into deterministic Python modules before the synthesis step ever runs. Using the Adapter, Strategy, Factory Method, and Observer patterns kept every external dependency—including PDF extraction, `google-genai`, and SQLite persistence—behind narrow interfaces so our unit tests and continuous integration pipeline run completely offline in under a second. Choosing Swagger and OpenAPI 3.1 as my self-directed tool beyond the sessional syllabus also proved valuable: writing strict Pydantic schemas forced me to keep API contracts clean between the FastAPI backend and the TypeScript frontend.

=== Challenges Faced and How They Were Resolved
Three concrete engineering challenges shaped the final system. First, during tight study-budget testing (such as fitting a 15-slide AI deck into a 15-minute cram window), the sum of minimum per-tier time floors exceeded the total available budget. I resolved this by implementing a deterministic priority-deferral loop that defers lowest-priority `skim` slides first, followed by `core` and lower-priority `deep_dive` slides, while keeping the highest-priority slide active and preserving visibility of deferred slides in the UI matrix. Second, SQLite connection handling initially emitted Python `ResourceWarning` messages because `with sqlite3.connect(...)` commits transactions without closing the underlying connection handle; wrapping connections in a `@contextmanager` with `finally: conn.close()` fixed the leak under strict `-W error` test runs. Third, automating the React range slider inside headless Selenium failed under simple keystrokes, requiring a `HTMLInputElement.prototype.value` setter combined with `input` and `change` events to trigger React state updates reliably.

=== Honest Evaluation of Learning Resources
The official FastAPI documentation and OpenAPI specification were the strongest resources I used: their Pydantic v2 schema examples translated directly into working routes and automated `/openapi.json` contract tests without guesswork. By contrast, many online RAG tutorials relied on heavy wrapper frameworks and cloud-only vector databases that hid retrieval scoring and complicated offline testing. Implementing BM25 and character n-gram similarity directly in small, well-tested Python functions gave me far better control and made debugging cross-slide prerequisite links straightforward. Similarly, the Selenium 4 documentation on headless Chromium and `WebDriverWait` prevented flaky `sleep`-based tests, though real browser debugging was still necessary to handle React controlled inputs cleanly.

=== Next-Skill Plan
From the lessons in this project, my next learning goal is mastering end-to-end RAG evaluation and structured LLM testing using frameworks like Ragas alongside async background job queues (such as FastAPI background workers or Celery/Redis) for larger multi-document corpora. In SlidePilot, deterministic rules protected time budgets and output shapes, but evaluating whether retrieved prerequisite links and generated self-check questions actually improve student recall still relied on manual inspection. Learning quantitative retrieval-faithfulness metrics and non-blocking task queues will let me scale similar document pipelines to full semester textbook collections with measurable quality guarantees.
