# Final Exam Preparation, Phase 3

## Student workflow

After an examination analysis is ready, open **Study roadmap**. Enter the examination date and adjust available hours. The defaults are two hours per day, a preferred 40-minute session, the browser’s time zone, and a local study start time of 08:00. The preparation start defaults to today. Weekday overrides use Monday through Sunday, date overrides take precedence over weekday settings, and unavailable dates take precedence over both.

Use the overview to see priorities, coverage gaps, upcoming tasks and study time. The master roadmap retains every current topic and subtopic. It shows scheduled or recommended depth, source anchors, actual past questions, completion checks, and risks for reduced or deferred topics. The daily view records completion, minutes spent and missed sessions. Topic detail records confidence and completed topics. Question practice records self-reported outcomes separately from study sessions.

To adjust a schedule, select the current revision and open **Progress and replanning**. Replanning uses existing records, including partial and stuck question attempts, with the updated date or availability. If a different Phase 2 analysis is selected, its syllabus and evidence become the source of the new revision. Completed work and historical attempts remain in the course. Earlier schedules are inspectable from the revision picker.

## Architecture and persistence

```mermaid
sequenceDiagram
    actor Student
    participant API as Roadmap API
    participant Snapshot as Published Phase 2 result
    participant Scheduler as Deterministic scheduler
    participant Store as SQLite preparation tables
    Student->>API: Generate or replan with settings and current revision
    API->>Snapshot: Read cited topic, prerequisite and question facts
    API->>Store: Read guidance and course progress
    API->>Scheduler: Supply availability, evidence, and credited work
    Scheduler-->>API: Daily sessions and explicit tradeoffs
    API->>Store: Atomically publish next schedule revision
    Student->>API: Log study completion, confidence or question outcomes
    API->>Store: Persist progress independent of the schedule
```

Four additive tables use the existing owner-scoped SQLite database. `preparation_revisions` pins a Phase 2 analysis ID and stores immutable schedule snapshots, lineage, and an allocation summary. `preparation_topics` stores completion and confidence. `preparation_task_progress` records the original task, planned credit, actual minutes and missed status. `preparation_attempts` stores idempotent self-reported practice outcomes by stable question ID. A concurrent edit that no longer targets the current revision receives a conflict. Source lookup for exports reads document metadata.

## Scheduling and guidance

- Scheduling covers the requested preparation days before the exam date. The scheduler excludes the examination day because the start time of the exam is unspecified. It limits allocations to daily and total available minutes, subtracts logged time for the active day, and splits longer work at or below the preferred session duration.
- Confirmed prerequisites appear before their dependents. Cyclic or unresolved chains are warned about and can leave dependent topics deferred. A reduced prerequisite must still receive an adequate scheduled introductory block before later work uses it. The scheduler carries forward completed topics and credited study and practice.
- Full, balanced, high-yield and emergency strategies reflect estimated remaining workload and calendar capacity. These are scheduling policies with transparent tradeoffs. The saved Phase 2 scores retain their original meaning. Revision slots are limited and prioritize weak or high-priority topics, including a final cumulative review where time allows.
- Practice selects source-linked eligible questions, gives recurring families priority, and keeps a representative method variant and a distinct foundational exercise when present. Latest solved outcomes remove redundant first-pass practice. Latest partial or stuck outcomes inform the next plan. Where no question is available, practice uses the cited course example or method.
- Guidance uses a deterministic template with explicit topic, source anchors and checkable actions. Optional model assistance reuses the configured Phase 2 adapter on the first roadmap for a snapshot, with a small batch of at most ten topics and at most one retry. It suggests wording, depth and complexity from source excerpts. Identifiers and quoted anchors are validated against the supplied excerpts. Invalid or unavailable responses use the deterministic guide. Validated guidance is cached and kept with the roadmap. Replanning on the same snapshot makes zero provider calls and does not invoke document extraction or examination analysis.

## API and exports

All endpoints are under `/api/courses/{course_id}/roadmaps`.

| Method and path | Purpose |
| --- | --- |
| `GET /` | Lists saved revisions, newest first. |
| `POST /` | Generates or replans using `analysis_id`, settings and optional starting preparation. Pass `previous_revision_id` when replanning. |
| `GET /{revision_id}` | Returns the selected schedule plus current study, topic and practice history. |
| `PATCH /{revision_id}/tasks/{task_id}` | Records completion and actual minutes, marks a miss, or resets the task. |
| `PATCH /{revision_id}/topics/{topic_id}` | Sets completion or confidence. |
| `POST /{revision_id}/attempts` | Records a question outcome using a client attempt ID. |
| `GET /{revision_id}/export?format=markdown\|json\|ics` | Downloads the selected revision in the requested format. |

Markdown includes instructions, priorities, risks and linked source pages. JSON includes the structured schedule and progress records. ICS includes timed events in UTC resolved from the selected local time zone. Importing a later revision replaces it only when the calendar client is instructed to remove the earlier import. Source links resolve against the SlidePilot server that produced the export.

## Evaluation and Phase 4 handoff

Automated tests use synthetic sources and offline provider doubles. Estimated durations, depth thresholds, practice selection and guidance quality still need calibration on the user-provided evaluation packs. Complex scans and unavailable material can limit the specificity of instructions. Confidence and question outcomes are self-reported. Daily planning uses one start time and a minutes budget per date. The system does not infer multiple free time windows or synchronize calendar edits.

Phase 4 can consume the source-linked roadmap, recurring families and practice outcomes alongside verified Phase 2 exam formats. Phase 3 delivers source-based preparation and self-reported tracking. It leaves generated mocks, solutions and grading for later phases.

Verification on Python 3.12 and Node 22 passed 58 backend tests with 91.49% statement coverage, TypeScript, Vitest, the production build, and four Chromium journeys. The original eight CT paths and 13 CT schemas matched the baseline. All 19 pre-roadmap API paths and their associated schema definitions matched as well. The roadmap test covers upload through analysis, scheduling, source inspection, completion and practice, replanning, and calendar export.
