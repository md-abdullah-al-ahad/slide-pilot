# SlidePilot frontend

The Circle-based workspace supports listing, searching, sorting, and creating courses through the existing FastAPI API. Stage 2 adds a course overview, document uploads and inspection, and preparation entry points. The preparation planners will be built in later stages.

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

The API modules were recovered from Git and the historical CT and simulation tests supplied cases for the API regression suite. The Stage 1 and Stage 2 Selenium tests cover the shell and the document workflow against isolated FastAPI databases. The legacy workflow tests remain available in `e2e/test_slide_pilot_e2e.py` for when those screens are rebuilt.
