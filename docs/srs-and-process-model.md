# Software Requirements Specification & Process Model — SlidePilot

## 1. Project Overview
SlidePilot converts uploaded lecture slide decks (`.pdf`, `.md`, `.txt`) and optional syllabus/exam topics into a phased, time-budgeted study plan. Rather than treating every slide equally or acting as an unconstrained chatbot, it combines deterministic structural slide scoring, cross-slide/syllabus RAG, and structured study synthesis to tell a student **what to study**, **which concepts to study**, and **how many minutes to spend on each slide**.

## 2. Chosen Software Process Model
**Model Selected:** Iterative and Incremental Agile (4 vertical-slice iterations).

### Justification
- **Incremental Module Delivery:** Each Lab 6 requirement maps cleanly to testable vertical increments: (1) slide ingestion and hygiene rules, (2) deterministic density/budget engine and RAG, (3) study synthesis, persistence, observers, and exporters, and (4) FastAPI OpenAPI, React SPA, Selenium E2E, and CI.
- **Early Risk Reduction:** Implementing deterministic unit tests (`pytest`) before building UI/E2E eliminated hidden budget-packing bugs early (such as tight 15-minute cram budgets exceeding per-tier floors).
- **Rejected Alternative (Waterfall):** Deferring UI, Selenium, and OpenAPI integration until the end would hide integration mismatches between Python backend schemas and the TypeScript client until late in the project.

## 3. Functional Requirements
1. **FR-01 (Multi-Format Deck Ingestion):** The system shall parse uploaded `.pdf`, `.md`, and `.txt` lecture decks into ordered slide records (`SlideSourceAdapter`).
2. **FR-02 (Input Hygiene Guardrails):** The system shall reject files exceeding 15 MB, empty files, unsupported extensions, and scanned zero-text PDFs with `HTTP 422`.
3. **FR-03 (Structural Feature Extraction):** The system shall deterministically count words, bullet items, formula tokens, code lines, and boilerplate markers per slide.
4. **FR-04 (Syllabus & Cross-Slide RAG):** The system shall score slide relevance against optional syllabus/exam topics and identify earlier prerequisite slides (`CrossReference`).
5. **FR-05 (Deterministic Depth Classification):** The system shall classify each slide as `skip`, `skim`, `core`, or `deep_dive` using structural density and syllabus scores.
6. **FR-06 (Time-Budget Phase Packing):** The system shall group non-skipped slides into ordered study phases whose total `allocated_minutes` never exceeds `available_minutes` (`15..360`).
7. **FR-07 (Mode-Aware Study Synthesis):** The system shall generate phase titles, concepts to study, focus/skim guidance, and mode-specific self-check questions (`quick_cram`, `ct_prep`, `deep_mastery`) via live `google-genai` or offline grounded fallback.
8. **FR-08 (Live Re-Budgeting):** The system shall re-pack stored decks for updated minute budgets or study modes without requiring file re-upload.
9. **FR-09 (Progress & Confidence Tracking):** The system shall persist phase completion toggles and `1..5` confidence ratings in SQLite and flag low-confidence (`<= 2`) phases.
10. **FR-10 (Multi-Format Plan Export):** The system shall export saved plans as Markdown (`.md`), JSON (`.json`), or RFC-5545 calendar schedules (`.ics`).

## 4. Non-Functional Requirements
1. **NFR-01 (Offline CI Determinism):** Core unit tests and Selenium E2E tests shall run 100% offline on CPU without paid API keys.
2. **NFR-02 (Test Coverage):** Backend domain and API tests shall maintain `>= 85%` line coverage.
3. **NFR-03 (Fast Re-Budget Latency):** Same-mode minute re-budgeting shall complete deterministically in `< 50 ms`.
4. **NFR-04 (API Contract Clarity):** Every REST endpoint shall expose Pydantic v2 schemas in OpenAPI 3.1 (`/openapi.json` and Swagger UI `/docs`).
5. **NFR-05 (Extensibility):** New slide formats, retrieval strategies, study modes, and export formats shall be addable without modifying existing route handlers.

## 5. User Stories
1. **US-01:** As a student with 30 minutes before a class test, I want the planner to skip title/outline slides and defer low-priority slides so I focus only on high-yield material.
2. **US-02:** As a student studying a dense algorithm deck, I want cross-slide prerequisite links telling me which earlier definition slide to review first.
3. **US-03:** As a student revising weak areas, I want to rate my confidence (`1..5`) per phase so shaky topics are flagged as needing review.
4. **US-04:** As a student organizing my week, I want to export my study phases as an `.ics` calendar file to import into my calendar app.
5. **US-05:** As a developer integrating with the engine, I want interactive Swagger/OpenAPI documentation to inspect and test endpoints directly.

## 6. UI Prototype / Wireframe Overview
```text
+-----------------------------------------------------------------------------+
| SlidePilot                                  [Saved Plans v]  [OpenAPI Docs] |
+-----------------------------------------------------------------------------+
| 1. Lecture Deck & Study Budget               [Load Sample AI Deck (15)]     |
| [Choose File (.pdf/.md/.txt)]    [Syllabus / CT Topics (textarea)        ]  |
| Minutes Slider [====o----] 60m   Mode [CT Prep v]  RAG [BM25 v]  [Generate] |
+-----------------------------------------------------------------------------+
| Deck: Lecture 11 | Allocated: 60/60m | Completion: 25% | 3 skipped, 0 def   |
| [Re-Budget Active Plan]      [Phased Plan] [Slide Depth Matrix] [Export]    |
+-----------------------------------------------------------------------------+
| [deep_dive] Phase 2 (Slides 6-8 | 21 min)        [x] Completed  Conf [2 v]  |
| Concepts: [MINIMAX] [utility] [complexity]                     [Needs Review]|
| Focus: Master MINIMAX(s) backup rule and O(b^m) complexity.                 |
| Prereq: Review 'Formal Game Definition' (Slide 4).                          |
| > Self-Check Questions (2)                                                  |
+-----------------------------------------------------------------------------+
```
