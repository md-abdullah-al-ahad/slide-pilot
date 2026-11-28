# Final Exam Preparation, Phase 2

## Local operation

Start the same API and database as in Phase 1. Run `python -m app.workspace.worker` in the backend environment. The worker drains library extraction before claiming compatible Final Exam jobs. In Final Exam Preparation, upload a syllabus, materials and any available past papers, select the current syllabus, and choose **Analyze course**. Selecting the current syllabus also lets the system treat other supplied syllabus documents as historical context.

Embedded text is used by default. Local OCR uses `pdftoppm` and `tesseract` on the worker’s PATH with the corresponding Tesseract language data installed. `SLIDEPILOT_OCR_LANGUAGE` defaults to `eng`. If those tools are unavailable, a configured multimodal provider can transcribe a physical page. Otherwise unresolved content appears in Review evidence. Original files and CT extraction remain available.

Gemini assistance is optional and requires both `GEMINI_API_KEY` and `SLIDEPILOT_FINAL_GEMINI_MODEL` in the worker environment. Configure it only for documents authorized for the selected provider. This setting is independent of CT's `GEMINI_MODEL`. The default evidence path is local. CI uses fake adapters and synthetic inputs.

| Setting | Default | Effect |
| --- | --- | --- |
| `SLIDEPILOT_OCR_PAGES` | 60 | New local OCR attempts per analysis. Cached OCR is reused. |
| `SLIDEPILOT_FINAL_RUN_CALLS` | 24 | External calls per run, including retries. |
| `SLIDEPILOT_FINAL_DAILY_CALLS` | 75 | External calls per owner and model each UTC day. |

The adapter uses small structured requests, validates exact supplied IDs and anchors where possible, caches accepted results by model, task and evidence, and permits at most one repair or retry. A quota response pauses that model for two minutes. The deterministic pipeline can still publish partial results. PDF vision sends at most one physical PDF page in a request, subject to its payload cap.

## Components and database

```mermaid
sequenceDiagram
    actor Student
    participant API as Final Exam API
    participant DB as SQLite
    participant Worker as Existing extraction worker
    participant Evidence as Evidence and reconciliation
    Student->>API: Select syllabus and queue analysis
    API->>DB: Pin document IDs and policy
    Worker->>DB: Lease run after library extraction
    Worker->>Evidence: Load native pages and apply cached OCR or corrections
    Evidence->>Evidence: Map topics, reconcile choices, aggregate history and score
    Worker->>DB: Publish validated result atomically
    Student->>API: Read coverage, search questions, inspect originals
    Student->>API: Submit a targeted correction as a new revision
```

- `final_exam_runs` stores the selected syllabus, immutable document IDs, preparation inputs, policy, revision lineage, lease, and validated JSON result with effective provider and pipeline version. Duplicate active submissions share the same job. Earlier published results remain readable after corrections.
- `final_exam_cache` stores owner-scoped OCR, parsed-paper and validated model artifacts. `final_exam_model_usage` enforces call limits and provider cooldowns. All tables are additive to the Phase 1 SQLite schema. Phase 2 leaves the original document bytes and CT storage alone.
- Source references contain the immutable library document ID, physical PDF page or text line range, and a quoted anchor where available. OCR and corrected line ranges describe the derived transcription and point to the original physical page. Figures and tables open in their original pages.

## API contract

All routes below are under `/api/courses/{course_id}/analyses`. The existing CT OpenAPI paths and schemas are unchanged.

| Method and path | Response |
| --- | --- |
| `POST /` | Queues an analysis. The request accepts `syllabus_document_id`, an optional preparation level from 0 to 5 per topic, and a versioned scoring policy. |
| `GET /` and `GET /{id}` | List of recent runs and status of one run. |
| `GET /{id}/result` | Validated result snapshot with hierarchy, sources, coverage, prerequisites, questions, paper rules, families, statistics, both scores, and notices. |
| `POST /{id}/corrections` | Queues a revision with corrected topic records, page transcriptions or question marks and mappings. Changes are validated against the source run. |
| `GET /{id}/questions` | Paged question results with search, full filter set, and sorting. |

## Evidence and scoring rules

- Strong lexical matches publish automatically. Syllabus hierarchy and explicit prerequisite statements carry source links. Coverage describes available materials using complete, partial, missing and uncertain states. Outside-syllabus flags use affirmative evidence such as a distinct historical syllabus match, an explicit scope statement, or a grounded semantic assessment.
- Frequency uses eligible complete, identified papers and counts individual question parts. An identified same-sitting variant does not create a separate recurrence appearance or additional support for a likely format. Offered marks count all printed options. Required ranges use the best and worst valid selections in supported choice groups. Shared, unclear and unmapped marks stay unallocated. Results display the denominator for each measure.
- Academic Importance starts with a positive current-syllabus baseline and adds syllabus emphasis, conceptual role and prerequisite leverage. Exam Preparation Priority adds bounded historical marks, recurrence and optional learner preparation gaps. The weighting policy and component values appear in the snapshot. History contributes less when samples are sparse. Available time belongs to scheduling in Phase 3.
- Historical format inference is a preparation suggestion when a consistent format has support from multiple comparable sittings. The interface shows the observed papers, instructions, denominators and conflicts. Some paper structures use choices that the current validator cannot safely reconcile. Those papers retain browseable questions and warnings.

## Evaluation, limitations and Phase 3 handoff

Automated checks use only synthetic documents. They cover multipage wording, missing and unreadable pages, table and figure references, mathematical tokens, choice-group reconciliation, syllabus changes, duplicate papers, semantic validation, source corrections and lease recovery. A separate synthetic smoke test exercised Poppler rendering and Tesseract on an image-only PDF and checked exact marks and deduplication against the matching native PDF.

Real examination accuracy, equation fidelity, semantic classifications and provider latency and quotas still require the user-supplied evaluation packs. The current parser handles common numbered and English-language formats, with explicit warnings for unsupported or conflicting choice structures. Visual references preserve source context, and equation OCR, tables with complex layouts, handwriting, diagrams and cross-layout segmentation need real-world calibration. This release preserves figures and tables in original pages and does not reconstruct them as structured graphics or cells.

The first deployment remains a local SQLite workspace. Snapshot queries and the in-process bank filter are bounded for the pilot. An analysis supports up to 60 documents, 1,600 physical pages, six million extracted characters, 300 current topics and 3,500 questions. Wider template support, granular manual mark splits, and corpus-driven threshold tuning remain technical debt.

Phase 3 can consume a pinned result's topic assessments, prerequisite edges, stable question IDs and source links directly. The Phase 2 schema has no time-budgeted schedule, mock generation or grading.

Final verification used Python 3.12 and Node 22. All 47 backend tests passed with 89.97% statement coverage. TypeScript, Vitest, the production build, and all three Chromium journeys passed. Comparison against the original CT OpenAPI document matched all eight paths and 13 schemas.
