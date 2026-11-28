# Final Exam Preparation, Phase 4

## Blueprint and Practice Workflows

After a Phase 2 examination analysis is ready, open **Exam simulation** in Final Exam Preparation. The blueprint engine inspects official examination format declarations in the current syllabus first; when unavailable, it checks reconciled Phase 2 paper structures and distinguishes:

- **Official (`official`)**: explicit duration, total marks, and satisfiable section/selection rules stated in the current syllabus document.
- **Historically inferred (`historically_inferred`)**: consistent structure observed across verified `required_eligible` past papers.
- **Insufficient (`insufficient`)**: zero verified papers or conflicting historical formats across sittings. Rules are never invented when evidence is insufficient.
- **Student adjusted (`adjusted`)**: customized duration, total marks, sections, compulsory labels, and selection rules validated deterministically.

Even when a full mock blueprint is insufficient, students can launch targeted practice sessions preserving original question wording, marks, mathematical expressions, visual page citations, and source links:

- Original previous-year examination paper (`original_paper`)
- Topic-specific practice (`topic`)
- Recurring question families (`family`)
- Weak topics (`weak_topics`)
- High-priority concepts (`high_priority`)
- Mixed-topic practice (`mixed`)

## Mock Generation and Validation

Two distinct mock examination modes are supported:

1. **Historical Question Mock (`historical_mock`)**: deterministically assembles actual previous-year questions matching the confirmed blueprint's sections, compulsory rules, optional selection counts, and marks distribution, prioritizing syllabus coverage, weak topics, and preparation priority. Works 100% offline with zero external LLM calls.
2. **AI-Generated Mock (`ai_mock`)**: optionally uses `ModelAssistant` (`GEMINI_API_KEY` + `SLIDEPILOT_FINAL_GEMINI_MODEL`) to generate novel questions grounded in the current syllabus, lecture excerpts, recurring families, and blueprint slots. Generated items are explicitly labeled as AI-generated practice items and never described as predictions of upcoming exams.

Before publishing any mock examination, `validate_exam` verifies:

- Total marks and section-level marks across all valid selection paths
- Compulsory question requirements, optional selection counts, and subpart mark rollups
- Current syllabus relevance (excluding out-of-syllabus questions)
- Duplicate and near-duplicate rejection (both intra-exam and against historical prompts for AI items)
- Mathematical completeness (balanced delimiters, no `[illegible]` or dangling operators) and figure/diagram references
- Verified source references
- Optional LLM semantic validation of topic relevance and answerability (with an explicit advisory that mathematical correctness is not automatically proved)

If a valid mock cannot be constructed (for example, insufficient question bank, incompatible marks, or provider failure), the engine explains the limitation and offers a clearly labeled `practice_fallback` set instead of silently publishing an invalid mock.

## Simulation Timer, Review, and Roadmap Integration

- **Simulation Interface**: tracks a server-backed countdown timer (pause, resume, automatic `timed_out` expiry), section/question navigation, compulsory locks, optional selection-count & marks tracking, attempted/review flags, and physical-paper workflows (never requiring lengthy handwritten answers to be typed).
- **Post-Exam Review**: records per-question outcomes (`solved`, `partial`, `stuck`, `unattempted`), optional self-assessed marks, time-management difficulty, and conceptual weaknesses. Identifies weak topics, weak families, concepts to revise, and follow-up practice while explicitly marking all scores as **self-reported**.
- **Roadmap Integration**: syncs historical question outcomes into `preparation_attempts` and feeds simulation weak topics into `RoadmapService` / `build_schedule`, supporting scheduled `mock_exam` and `mock_review` blocks alongside existing completed progress without reprocessing documents.

## Additive Database and API Contracts

Three additive SQLite tables extend the owner-scoped workspace in `backend/app/simulation/storage.py`:

- `simulation_blueprints`
- `simulation_exams`
- `simulation_sessions`

All endpoints are mounted under `/api/courses/{course_id}/simulations`:

| Method and path | Purpose |
| --- | --- |
| `GET /blueprint?analysis_id=...` | Derive or return the current `ExamBlueprint`. |
| `PUT /blueprint` | Validate and save a student-adjusted blueprint. |
| `POST /practice` | Assemble a source-preserving practice session. |
| `POST /mocks` | Generate and validate a `historical_mock` or `ai_mock` (or `practice_fallback`). |
| `GET /exams` and `GET /exams/{exam_id}` | List or inspect generated exams and practice sets. |
| `GET /sessions` and `POST /sessions` | List attempt history or start a timed simulation session. |
| `GET /sessions/{session_id}` | Read session state with live remaining timer calculation. |
| `PATCH /sessions/{session_id}` | Save question selection/attempt progress, pause, resume, or complete. |
| `POST /sessions/{session_id}/review` | Submit self-reported post-exam review and optionally sync to roadmap. |

## Limitations and Evaluation Requirements

- Automated verification uses synthetic fixtures and offline provider doubles. Real-world question quality, AI generation fidelity, and blueprint coverage still require evaluation on the user-supplied academic packs.
- Automatic grading of handwritten answers, AI-generated worked solutions, and unvalidated score predictions are intentionally excluded.
