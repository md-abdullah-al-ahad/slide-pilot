# SlidePilot

RAG-powered, deterministic-rule-guided Phased Lecture Study Planner (`CSE 3206` Lab 6 Capstone).

Converts lecture slide decks (`PDF`, `Markdown`, `TXT`) and optional syllabus/exam topics into:
- Ordered study phases with exact slide ranges (**what to study**)
- Ranked key concepts, formulas, and cross-slide prerequisite links (**what concepts to study**)
- Deterministic depth tiers (`Skip`, `Skim`, `Core`, `Deep Dive`) and minute allocations fitted to your available study time (**how much to study per slide**)

## Verification & CI
- Backend unit, mock, and OpenAPI contract tests: `pytest -W error --cov=app --cov-fail-under=85 -v`
- Frontend TypeScript, Vitest, and Vite build: `npx tsc --noEmit && npm test -- --run && npm run build`
- Headless Chromium Selenium E2E: `pytest ../e2e/test_slide_pilot_e2e.py -v`
- Automated GitHub Actions CI runs on every push and pull request (`.github/workflows/ci.yml`).
