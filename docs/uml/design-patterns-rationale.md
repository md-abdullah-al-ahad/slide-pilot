# Design Patterns & Rejected Alternatives

SlidePilot applies **4 Gang of Four patterns across all 3 categories**:

1. **Adapter (Structural)** — `SlideSourceAdapter` (`PdfSlideAdapter`, `MarkdownSlideAdapter`, `TextSlideAdapter`) & `StudySynthesizerAdapter` (`GeminiStudySynthesizerAdapter`, `GroundedLocalSynthesizerAdapter`, `MockStudySynthesizerAdapter`)
   - **Problem Solved:** Normalizes heterogeneous lecture slide inputs and isolates external `pypdf` / `google-genai` API calls behind clean interfaces so offline tests and CI never depend on network access or external keys.
   - **Rejected Alternative:** Inline `if ext == ".pdf": ...` branching and direct SDK calls inside FastAPI route handlers, which couples HTTP handlers to external I/O and prevents mocked unit testing.

2. **Strategy (Behavioral)** — `RetrievalStrategy` (`Bm25SlideRetrievalStrategy`, `HybridLexicalCharNgramStrategy`) & `StudyModeStrategy` (`QuickCramStrategy`, `CtPrepStrategy`, `DeepMasteryStrategy`)
   - **Problem Solved:** Allows runtime selection of both RAG scoring algorithms and pacing/question-count study modes without modifying the deterministic budget packer (`rules/engine.py`) or orchestration service.
   - **Rejected Alternative:** String-flag `if/elif` chains inside `pack_phases` and `build_phase_content`, which violates the Open/Closed Principle whenever a new retrieval metric or study mode is added.

3. **Factory Method (Creational)** — `PlanExporterFactory.create(fmt)` (`MarkdownPlanExporter`, `JsonPlanExporter`, `IcsCalendarExporter`)
   - **Problem Solved:** Encapsulates exporter instantiation and MIME/extension metadata behind a single creational boundary used by `GET /api/plans/{plan_id}/export`.
   - **Rejected Alternative:** Direct class construction switches inside the FastAPI export endpoint.

4. **Observer (Behavioral)** — `ProgressSubject` -> `PlanProgressObserver`, `StudyLogObserver`
   - **Problem Solved:** Decouples phase completion/confidence updates (`PATCH /api/plans/{plan_id}/phases/{phase_id}`) from downstream side effects (calculating completion %, flagging low-confidence phases, and persisting audit events).
   - **Rejected Alternative:** Embedding summary recalculation and audit SQL inserts directly inside the repository update method.
