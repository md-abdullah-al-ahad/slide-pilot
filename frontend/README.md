# SlidePilot frontend

The Circle-based workspace supports listing, searching, sorting, and creating courses through the existing FastAPI API. Stage 2 adds a course overview, document uploads and inspection, and preparation entry points. Students can use CT Preparation from a lecture upload or the course library, and use Final Exam Preparation for syllabus analysis, scheduling, and exam practice.

## Development

Use Node 22.22.2 or later in the Node 22 series, as used by CI. Start FastAPI from `backend/` using the repository quick start, then run the frontend from this directory.

```sh
npm ci
npm run dev
```

Vite proxies `/api`, `/docs`, and `/openapi.json` to `http://127.0.0.1:8000`. Set `SLIDEPILOT_API_TARGET` in `.env.local` to use another local API origin. Production requests use the same origin as the page. FastAPI can serve the output of `npm run build` from `frontend/dist/`.

## Document extraction

Start the existing worker from `backend/` to process queued documents.

```sh
.venv/bin/python -m app.workspace.worker
```

The API and worker use the same database and document directory. Each upload request sends one PDF, Markdown, or TXT file and its role. The library polls only while extraction is queued or running. PDF page selectors use physical pages. The browser’s PDF viewer renders originals, and **Open original** opens the file separately.

## CT Preparation

Open **CT Preparation** to upload a lecture, choose an extracted course document, or continue a saved plan. The configuration defaults to 60 minutes, CT Preparation mode, and BM25 retrieval. The study workspace shows one phase at a time with slide references, concepts, practice questions, and progress controls. The slide depth matrix exposes the individual classifications and their reasons.

The frontend uses the existing `/api/plans` routes for generation, saved plans, progress, rebudgeting, deletion, and Markdown, JSON, and ICS exports. Course-library generation uses `POST /api/courses/{course_id}/documents/{document_id}/ct-plans`. A successful library generation records the original document link in that browser because CT plan responses carry no document ID. PDF slide references resolve to physical pages using the existing extracted-page endpoint, excluding pages with empty extracted text in the same order as the CT adapter.

A direct upload or legacy plan exposes its saved slide analysis and generated guidance. Its original file and extracted slide bodies are unavailable through the CT API. For a course-linked plan, clearing browser storage or switching browsers can also remove the original-document link. Rebudgeting reuses progress only for identical phase slide groups with the same study mode and retrieval strategy. Changed groups may be synthesized again by the configured provider.

## Final Exam Preparation

Start the FastAPI application and the document worker in separate terminals. Open **My Courses**, create a course, and upload the syllabus and any lecture, supporting material, or past-paper files. Open **Final Exam Preparation**, choose the current syllabus, and select **Analyze course**. Historical papers are optional. The workspace keeps the queued or processing analysis accessible on refresh and displays available evidence when the worker publishes a revision.

- **Exam Intelligence** shows source-linked coverage, separate academic and exam preparation scores, historical statistics, paper rules, and evidence corrections. A saved correction queues a new analysis revision. Offered and required marks have separate evidence denominators.
- **Question Bank** applies the backend filters and pagination. The question panel shows exact wording, related questions, original sources, and practice outcomes for a matching roadmap.
- **Study Roadmap** generates a schedule from a published analysis, tracks task and topic progress, and exports Markdown, JSON, and ICS. The current revision can be replanned with updated dates, availability, and exam evidence. Earlier revisions remain accessible.
- **Exam Practice** opens the current blueprint, historical practice sets, both mock modes, timed attempts, and self-reported reviews. Session timing is synchronized with the server. A practice fallback is labeled separately when a valid mock cannot be generated.

Original PDF display uses the browser's built-in PDF renderer. When an original PDF preview is unavailable, use **Open original** or **Extracted text** in the source inspector. OCR quality, provider behavior, and academic accuracy require evaluation with the actual course materials. A configured semantic provider is required for AI-generated mocks. Historical practice and snapshot-based roadmaps run locally.

## Design system

Open `/dev/design-system` in Vite development mode to inspect the components in light or dark mode. The examples use synthetic data. Tailwind theme variables live in `src/index.css`, and shadcn registry configuration lives in `components.json`.

The light and dark palettes, 244 px sidebar, 260 px mobile drawer, inset workspace, and sidebar composition derive from Circle at commit `b0ba7ddcc3d0f4c16092236ca6a01b56c0614810`. SlidePilot uses self-hosted Inter and the Radix shadcn registry. The notices for both projects ship in the public build. [Circle source](https://github.com/ln-dev7/circle/tree/b0ba7ddcc3d0f4c16092236ca6a01b56c0614810) · [Circle license](public/licenses/circle.txt) · [shadcn license](public/licenses/shadcn.txt)

## Verification

```sh
npm run typecheck
npm run lint
npm run format:check
npm test -- --run
npm run build
```

The full Selenium suite covers the application shell, document workflow, CT Preparation, and Final Exam Preparation using isolated FastAPI databases and synthetic materials. The historical behavioral tests in `e2e/test_slide_pilot_e2e.py` use the rebuilt interface. From `backend/`, run the suite after the production build.

```sh
.venv/bin/pytest ../e2e -v
```

Set `SLIDEPILOT_SCREENSHOTS` to an existing output directory to capture the Final Exam browser walkthroughs.
