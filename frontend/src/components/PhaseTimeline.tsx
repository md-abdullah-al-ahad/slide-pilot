import type { StudyPhase } from "../api/types";

interface PhaseTimelineProps {
  phases: StudyPhase[];
  lowConfidenceIds: string[];
  onToggleComplete: (phaseId: string, completed: boolean) => void;
  onConfidenceChange: (phaseId: string, rating: number) => void;
}

export function PhaseTimeline({
  phases,
  lowConfidenceIds,
  onToggleComplete,
  onConfidenceChange,
}: PhaseTimelineProps) {
  return (
    <div className="phase-list">
      {phases.map((phase, idx) => {
        const slideSpan =
          phase.slide_numbers.length === 1
            ? `Slide ${phase.slide_numbers[0]}`
            : `Slides ${phase.slide_numbers[0]}–${phase.slide_numbers[phase.slide_numbers.length - 1]}`;
        const needsReview = lowConfidenceIds.includes(phase.id);
        const stateClass = phase.completed
          ? "phase-done"
          : needsReview
            ? "phase-review"
            : "";

        return (
          <article
            key={phase.id}
            className={`phase-card ${stateClass}`}
            data-testid={`phase-card-${idx}`}
          >
            <div className="phase-header">
              <div>
                <div className="phase-meta">
                  <span className={`badge badge-${phase.primary_depth}`}>
                    {phase.primary_depth.replaceAll("_", " ")}
                  </span>
                  <span className="muted tabular">{slideSpan}</span>
                  <span className="muted">·</span>
                  <span className="muted tabular">{phase.allocated_minutes} min</span>
                  {needsReview && <span className="badge badge-warn">Needs Review</span>}
                </div>
                <h3>{phase.phase_title}</h3>
              </div>

              <div className="phase-actions">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    data-testid={`phase-complete-${idx}`}
                    checked={phase.completed}
                    onChange={(e) => onToggleComplete(phase.id, e.target.checked)}
                  />
                  Completed
                </label>

                <label className="confidence-label">
                  Confidence
                  <select
                    data-testid={`phase-confidence-${idx}`}
                    value={phase.confidence_rating ?? ""}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val >= 1 && val <= 5) {
                        onConfidenceChange(phase.id, val);
                      }
                    }}
                  >
                    <option value="">--</option>
                    <option value="1">1 - Lost</option>
                    <option value="2">2 - Shaky</option>
                    <option value="3">3 - Okay</option>
                    <option value="4">4 - Solid</option>
                    <option value="5">5 - Mastered</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="phase-body">
              <div className="concepts-row">
                <span className="muted">Concepts:</span>
                <div className="chip-list">
                  {phase.concepts_to_study.map((concept) => (
                    <span key={concept} className="concept-chip">
                      {concept}
                    </span>
                  ))}
                </div>
              </div>

              <div className="phase-guidance-grid">
                <div className="phase-guidance-col">
                  <strong>Focus On</strong>
                  <p>{phase.what_to_focus}</p>
                </div>
                <div className="phase-guidance-col">
                  <strong>Skim / Secondary</strong>
                  <p className="secondary-text">{phase.what_to_skim}</p>
                </div>
              </div>

              {phase.cross_refs.length > 0 && (
                <div className="prereq-box">
                  <strong>Prerequisite Slide Links (RAG)</strong>
                  <ul>
                    {phase.cross_refs.map((ref) => (
                      <li key={`${ref.from_slide_no}-${ref.to_slide_no}`}>{ref.note}</li>
                    ))}
                  </ul>
                </div>
              )}

              <details className="self-check">
                <summary>Self-Check Questions ({phase.self_check_questions.length})</summary>
                <ol>
                  {phase.self_check_questions.map((q, qIdx) => (
                    <li key={qIdx}>{q}</li>
                  ))}
                </ol>
              </details>
            </div>
          </article>
        );
      })}
    </div>
  );
}
