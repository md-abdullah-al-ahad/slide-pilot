# SlidePilot product expansion

## Phase 0 requirements and decisions

The first release targets one local user. CT Preparation keeps its existing API, pacing modes, saved plans, progress and exports. Final Exam Preparation has its own service and routes, with a course library shared by both modes. Every course and reusable file has an ownership boundary. The first deployment uses a single local owner. SQLite and private local file storage stay behind the API as the deployment evolves.

Final Exam analysis draws a distinction between historical observations, evidence-based preparation recommendations, and uncertainty. It reports recurring question families, topic marks, and observed exam structures. It can recommend a plausible structure when several comparable papers support it, with the source sittings, conflicting evidence and sample size visible. Current official instructions take precedence when supplied.

Academic Importance is derived from the current syllabus, conceptual role and prerequisite relationships. Exam Preparation Priority adds historical marks, recurrence and the learner's preparation gaps. Both policies have configurable, versioned weights and evidence breakdowns. Historical inputs have a bounded influence. A current topic deserves a positive academic baseline with or without historical evidence. Time and calendar availability constrain scheduling. Roadmap tasks specify a topic, depth, study instruction, source location, practice question when available, and minutes.

Reliable extraction and mapping can publish automatically. Review is reserved for unresolved ambiguity, conflicting scope or marks, and other issues that materially affect the outcome. Source inspection and corrections remain available for published results. Generated mocks, automatic grading, advanced difficulty prediction and distributed infrastructure are deferred.

## Release increments

| Phase | Working deliverable | Acceptance gate |
| --- | --- | --- |
| 0 | CT compatibility checks and evaluation design | Existing backend, frontend and browser checks pass. A stored CT plan and its progress and exports survive an app restart. |
| 1 | Local course library and independent CT and Final Exam entry points | New course uploads preserve physical PDF pages and text line locators. CT can generate from a ready lecture document in the library. Duplicate uploads reuse extraction. Interrupted processing can resume. Existing CT API and exports pass regressions. |
| 2 | Source-backed syllabus, question and structure analysis with both topic scores | Published questions, recurrence, marks and structure can be traced to their sources. Optional sections, different paper formats and syllabus changes have targeted tests. Flagged decisions can be corrected. |
| 3 | Time-budgeted study instructions and progress | Plans use the published Phase 2 evidence, fit availability and retain progress during replanning. Each scheduled study task identifies what to do, its depth, sources and time. |
| 4 | Timed practice and later mock generation | Practice sets enforce supported choice rules. Any generated items have an explicit origin and pass blueprint and quality checks. |

## Evaluation protocol

Automated tests use small synthetic fixtures in the test tree. Real evaluation inputs will be supplied by the project owner and kept outside the repository. Internally generated fixture PDFs exercise software invariants. Production accuracy claims require the supplied evaluation pack.

When the documents arrive, split examples by exam sitting so page duplicates and variants cannot leak into the evaluation set. Label question boundaries and subparts, exact marks, selection rules, syllabus version, topic matches, recurring problem families and source spans. Include native and scanned pages, math, figures, optional groups and changes in coverage where the pack permits. Record a second review of ambiguous gold labels. Compare scan and native strata independently.

On permitted samples, benchmark the free Gemini candidates that are available to the project. Use the same page or crop inputs, task schema and limits per candidate. Record model ID and tier, exact-field accuracy, question detection precision and recall, math transcription fidelity, schema-validation failures, incorrect unflagged results, latency and token, request and retry counts. Also measure topic and recurrence precision and recall and have reviewers rate whether roadmap recommendations can be followed from their references. Choose models by task after observing the results. Use the local text extractor as a baseline and record pages that require visual input. Keep provider credentials and real input and output artifacts outside source control.

## Phase 1 component and sequence view

```mermaid
flowchart LR
    UI["React CT and Final Exam entry points"] --> CT["Existing CT routes"]
    UI --> Courses["Course library API"]
    Courses --> Library["Local course library"]
    Library --> DB["SQLite course and document metadata"]
    Library --> Storage["Private file storage"]
    Worker["Local extraction worker"] --> Library
    Courses --> Service["Existing CT service"]
    CT --> Service
    Service --> Plans["Existing plan and progress tables"]
```

```mermaid
sequenceDiagram
    actor Student
    participant Library as Course API
    participant Store as SQLite and private files
    participant Worker as Extraction worker
    participant CT as CT service
    Student->>Library: Create a course and upload a document
    Library->>Store: Store original and queue extraction by content
    Library-->>Student: Return document ID and status
    Worker->>Store: Claim extraction with a lease
    Worker->>Store: Publish physical pages and extraction status
    Student->>Library: Inspect original or extracted pages
    Student->>Library: Generate a CT plan from a ready lecture
    Library->>Store: Read extracted pages
    Library->>CT: Pass the projected CT deck
    CT->>Store: Save standard CT plan
    CT-->>Student: Return phased study plan
```

## Phase 1 storage and API

```mermaid
erDiagram
    COURSES ||--o{ COURSE_DOCUMENTS : contains
    DOCUMENT_EXTRACTIONS ||--o{ COURSE_DOCUMENTS : serves
    DOCUMENT_EXTRACTIONS ||--o{ DOCUMENT_PAGES : produces
```

The additive tables use the existing SQLite file. Course documents have an owner, course, role and stable ID. The original bytes are stored outside the SPA by owner and SHA-256. Extraction is shared by owner, content hash and format. A duplicate upload in the same course and role returns the same document. Uploading the same content with another role or in another course owned by the same user shares the original and extraction.

The extraction row also holds the job state and a five minute lease. A worker restart can reclaim an expired lease. Each worker publishes its pages and ready status in one transaction, conditional on still holding the lease. A complete PDF without text keeps its original and page slots with a scan state. Mixed PDFs show the physical pages that lack text. PDF page numbers start at one, while Markdown and text have line ranges.

The additive API is under `/api/courses`. It supports creating and listing courses, uploading and listing documents, inspecting extracted pages and originals, and generating an ordinary CT plan from a ready lecture or supporting document. The new CT path projects physical pages onto the legacy slide numbers. Direct CT uploads, CT saved plan snapshots and the existing API remain compatible. Stored CT snapshots preserve rebudgeting even when the library worker is stopped.

The initial worker supports local PDF text and UTF-8 Markdown and TXT. The pilot limits are 15 MB per upload, 400 PDF pages and two million extracted characters. OCR and exam interpretation are subsequent stages. The file store and request authorization are designed for local use. Authentication, deletion and retention workflows, and resource isolation for public uploads are future release gates. Phase 1 validates basic file constraints and keeps workspace documents out of frontend static serving.

## Progress

- Phase 0 added CT persistence and export compatibility checks, the expanded requirements, and an evaluation protocol. The isolated run passed 24 backend tests at 93.81% coverage, TypeScript, Vitest, the production build, and the original Chromium flow.
- Phase 1 added the shared library, course and source APIs, isolated worker, source inspection and course document handoff to CT. The existing Gemini adapter accepts an optional model setting without changing its default. Model selection and live evaluation are pending user supplied documents and configured credentials.
- Phase 1 verification on Python 3.12 and Node 22 passed 31 backend tests at 95.15% coverage, TypeScript, Vitest, the production build, and both Chromium journeys. The OpenAPI comparison matched all 8 existing paths and 13 existing schemas. The new browser journey created a course, uploaded a synthetic lecture, ran the worker, inspected the source, generated a CT plan, and confirmed the plan was saved.

- Phase 2 added evidence processing and OCR, syllabus and coverage mapping, historical examination intelligence, the question bank, separate topic scores and targeted correction revisions. See the [Phase 2 implementation and operations](final-exam-phase-2.md).

- Phase 3 added snapshot-based study guidance, constrained scheduling, persistent progress, versioned replanning and roadmap exports. See the [Phase 3 implementation and operations](final-exam-phase-3.md).

- Phase 4 added the examination blueprint engine, past-paper and targeted practice, historical and grounded AI mock generation with deterministic/semantic validation, timed examination simulation, self-reported post-exam review, and Phase 3 roadmap scheduling integration. See the [Phase 4 implementation and operations](final-exam-phase-4.md).
