# Git & GitHub Workflow Evidence — SlidePilot

**Repository:** `https://github.com/md-abdullah-al-ahad/slide-pilot`

## 1. Feature Branches & Pull Requests

| PR | Branch | Purpose | Review & Outcome |
|---|---|---|---|
| **PR #1** | `feat/core-engine` | Implemented Modules 2–5 (`rules`, `retrieval`, `generation`, `workspace`, `reporting`) and 12 TDD tests (`baa3912`). | Reviewed interfaces, SQLite connection cleanup, and 92% coverage; **Accepted & Merged** (`62b25ec`). |
| **PR #2** | `feat/api-and-frontend` | Added FastAPI REST/OpenAPI layer, `SlidePilotService`, and React + TypeScript SPA (`2ebbb32`). | Review requested adding `422` invalid `study_mode` / unknown `sample_id` and `404` export checks. **Revised** in commit `db447f1`, re-verified, and **Merged** (`94ad548`). |
| **PR #3** | `feat/e2e-and-ci` | Added headless Chromium Selenium E2E test, `.github/workflows/ci.yml`, and CI instructions in `README.md` (`0e9a01c`). | GitHub Actions `SlidePilot CI/verify` passed; **Accepted & Merged** (`aa0f7cd`). |
| **PR #4** | `feat/lab6-docs` | Added SRS/process model, OMG UML diagram, learning log, reflection essay, compiled PDF report, and updated `README.md` (`cf3b168`). | Encountered and resolved merge conflict in `README.md` against `main` (`aa0f7cd`), verified CI, and **Merged** (`098e16b`). |
| **PR #5** | `feat/final-exam-course-library` | Added shared course library, durable SQLite extraction queue, and background worker (`610237b`). | CI passed; **Accepted & Merged** (`37b119e`). |
| **PR #6** | `feat/final-exam-intelligence-roadmap` | Added Final Exam syllabus coverage, historical trends, question bank, and personalized Study Roadmap (`d123b95`). | CI passed; **Accepted & Merged** (`6f19608`). |
| **PR #7** | `feat/final-exam-simulation-mocks` | Added Exam Blueprint engine, historical & AI-grounded mock generation/validation, timed simulation, and post-exam review (`0338b2a`). | CI passed; **Accepted & Merged** (`4f5d6de`). |
| **PR #8** | `redesign/frontend-v2` | Redesigned frontend tokens and layout (`7a122a8`). | **Merged** (`8857f03`). |
| **PR #9** | `frontend/complete-rebuild` | Rebuilt React frontend with Tailwind CSS v4 + Radix/shadcn UI primitives across Courses, CT, Final Exam, Roadmap, and Exam Practice (`a084087`..`f4f33a3`). | GitHub Actions `SlidePilot CI` run `#46185477993` passed (`2m 48s`); **Accepted & Merged** (`ee82254`). |

## 2. Merge Conflict & Resolution Note

- **Branches Involved:** `feat/lab6-docs` (`cf3b168`) merging updated `main` (`aa0f7cd`, which contained PR #3's `README.md` changes).
- **Conflicted File:** `README.md` (`CONFLICT (content): Merge conflict in README.md`).
- **Conflict Cause:** Both `feat/e2e-and-ci` (already merged to `main`) and `feat/lab6-docs` branched from `94ad548` and modified `README.md` independently — `main` added `## Verification & CI`, while `feat/lab6-docs` expanded `## Architecture & 5 Modules`, `## Self-Directed Tool Beyond Syllabus`, and `## Quick Start`.
- **Resolution Steps:**
  1. Ran `git merge main` inside `feat/lab6-docs` and inspected `<<<<<<< HEAD` / `=======` / `>>>>>>> main` conflict markers in `README.md`.
  2. Retained the full Architecture, OpenAPI, and Quick Start sections from `HEAD` while integrating the `## Verification & CI` section from `main` (and adding links to `docs/`).
  3. Removed all conflict markers, verified file contents, staged `README.md`, and completed merge commit `472afb1` on `feat/lab6-docs`.
