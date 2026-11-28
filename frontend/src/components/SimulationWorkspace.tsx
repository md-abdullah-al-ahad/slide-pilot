import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { AnalysisResult } from "../api/exams";
import { questionKinds } from "../api/exams";
import {
  adjustBlueprint,
  createMock,
  createPractice,
  getBlueprint,
  getSession,
  listSessions,
  startSession,
  submitReview,
  updateSession,
} from "../api/simulation";
import type {
  BlueprintSection,
  ExamBlueprint,
  ExamQuestion,
  GeneratedExam,
  PaperOrigin,
  QuestionResponseState,
  QuestionReviewInput,
  ReviewOutcome,
  SessionSummary,
  SimulationSession,
} from "../api/simulation";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";
import "../simulation.css";

const sourceKindLabels: Record<ExamBlueprint["source_kind"], string> = {
  official: "Official examination instructions",
  historically_inferred: "Historically inferred from past papers",
  adjusted: "Student adjusted",
  insufficient: "Insufficient evidence",
};

const modeLabels: Record<PaperOrigin, string> = {
  original_paper: "Original past paper",
  topic_practice: "Topic practice",
  family_practice: "Recurring family practice",
  weak_topics_practice: "Weak topics practice",
  high_priority_practice: "High-priority practice",
  mixed_practice: "Mixed-topic practice",
  historical_mock: "Historical-question mock",
  ai_mock: "AI-generated mock",
  practice_fallback: "Fallback practice set",
};

const outcomeLabels: Record<ReviewOutcome, string> = {
  solved: "Answered successfully",
  partial: "Partially answered",
  stuck: "Could not solve",
  unattempted: "Unattempted",
};

function formatTimer(seconds: number | null): string {
  if (seconds === null) return "Untimed";
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function SimulationWorkspace({
  context,
  analysisId,
  analysis,
  onFocusModeChange,
}: {
  context: SourceContext;
  analysisId: string;
  analysis: AnalysisResult;
  onFocusModeChange?: (focused: boolean) => void;
}) {
  const [blueprint, setBlueprint] = useState<ExamBlueprint | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [previewExam, setPreviewExam] = useState<GeneratedExam | null>(null);
  const [activeSession, setActiveSession] = useState<SimulationSession | null>(null);
  const [activeQId, setActiveQId] = useState<string>("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [practiceKind, setPracticeKind] = useState<
    "original_paper" | "topic" | "family" | "weak_topics" | "high_priority" | "mixed"
  >("original_paper");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const topicTitles = new Map(analysis.topics.map((t) => [t.id, t.title]));
  const familyTitles = new Map(analysis.families.map((f) => [f.id, f.title]));
  const isRunningExam = Boolean(
    activeSession && (activeSession.status === "in_progress" || activeSession.status === "paused"),
  );
  const isEnded = Boolean(
    activeSession && (activeSession.status === "completed" || activeSession.status === "timed_out"),
  );

  useEffect(() => {
    onFocusModeChange?.(isRunningExam);
    return () => onFocusModeChange?.(false);
  }, [isRunningExam, onFocusModeChange]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [bp, hist] = await Promise.all([
          getBlueprint(context.courseId, analysisId),
          listSessions(context.courseId),
        ]);
        if (!active) return;
        setBlueprint(bp);
        setSessions(hist);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load simulation workspace.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [context.courseId, analysisId]);

  useEffect(() => {
    if (!activeSession) {
      setRemaining(null);
      return;
    }
    setRemaining(activeSession.remaining_seconds);
    const firstQ = activeSession.exam.sections[0]?.questions[0]?.id ?? "";
    setActiveQId((prev) =>
      activeSession.exam.sections.some((s) => s.questions.some((q) => q.id === prev)) ? prev : firstQ,
    );
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "in_progress" || remaining === null) return;
    if (remaining <= 0) {
      void handleSessionAction("time_out");
      return;
    }
    const timer = window.setInterval(() => {
      setRemaining((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession?.id, activeSession?.status, remaining === 0]);

  async function refreshHistory() {
    try {
      setSessions(await listSessions(context.courseId));
    } catch {
      // Non-fatal history refresh failure
    }
  }

  async function handleStartExam(exam: GeneratedExam) {
    setBusy(true);
    setError(null);
    try {
      const started = await startSession(context.courseId, exam.id);
      setPreviewExam(null);
      setActiveSession(started);
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start examination session.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePractice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const kind = practiceKind;
    setBusy(true);
    setError(null);
    try {
      const exam = await createPractice(context.courseId, {
        analysis_id: analysisId,
        kind,
        paper_id: kind === "original_paper" ? String(data.get("paper_id") || "") : undefined,
        topic_ids: kind === "topic" ? data.getAll("topic_ids").map(String) : undefined,
        family_id: kind === "family" ? String(data.get("family_id") || "") : undefined,
        limit: Number(data.get("limit") || 6),
      });
      setPreviewExam(exam);
      setActiveSession(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assemble practice session.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateMock(mode: "historical_mock" | "ai_mock") {
    setBusy(true);
    setError(null);
    try {
      const exam = await createMock(context.courseId, {
        analysis_id: analysisId,
        mode,
        blueprint_id: blueprint?.id,
        use_model: mode === "ai_mock",
        allow_practice_fallback: true,
      });
      setPreviewExam(exam);
      setActiveSession(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate mock examination.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSessionAction(
    action: "save_progress" | "pause" | "resume" | "complete" | "time_out",
    nextResponses?: Record<string, QuestionResponseState>,
  ) {
    if (!activeSession) return;
    setBusy(true);
    setError(null);
    try {
      const elapsed =
        activeSession.duration_seconds !== null && remaining !== null
          ? Math.max(0, activeSession.duration_seconds - remaining)
          : activeSession.elapsed_seconds;
      const updated = await updateSession(context.courseId, activeSession.id, {
        action,
        responses: nextResponses,
        elapsed_seconds: elapsed,
      });
      setActiveSession(updated);
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update session.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenSession(sessionId: string) {
    setBusy(true);
    setError(null);
    try {
      const loaded = await getSession(context.courseId, sessionId);
      setPreviewExam(null);
      setActiveSession(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load session.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveReview(payload: {
    outcomes: QuestionReviewInput[];
    time_management_difficulty: boolean;
    time_management_note: string;
    conceptual_weaknesses: string[];
    sync_to_roadmap: boolean;
    use_model: boolean;
  }) {
    if (!activeSession) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await submitReview(context.courseId, activeSession.id, payload);
      setActiveSession(updated);
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save post-exam review.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="muted" role="status">Loading examination simulator…</p>;

  return (
    <section className="simulation-panel" aria-labelledby="simulation-heading">
      {!isRunningExam && (
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 id="simulation-heading">Examination simulation and mock exams</h3>
            <p className="muted">Verify structure rules, assemble historical or AI-grounded papers, and sit focused timed mocks.</p>
          </div>
        </div>
      )}

      {error && <p className="error-banner" role="alert">{error}</p>}

      {!activeSession && blueprint && (
        <BlueprintPanel
          blueprint={blueprint}
          topicTitles={topicTitles}
          context={context}
          busy={busy}
          onSave={async (payload) => {
            setBusy(true);
            setError(null);
            try {
              setBlueprint(await adjustBlueprint(context.courseId, payload));
            } catch (err) {
              setError(err instanceof Error ? err.message : "Blueprint adjustment failed.");
            } finally {
              setBusy(false);
            }
          }}
        />
      )}

      {!activeSession && (
        <section className="simulation-banner" aria-labelledby="generate-sim-heading">
          <div className="toolbar-between">
            <div>
              <h4 id="generate-sim-heading">Start practice or generate a mock examination</h4>
              <p className="muted">
                Choose a deterministic historical mock or generate fresh practice questions anchored to recurring exam patterns.
              </p>
            </div>
            <div className="toolbar-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !blueprint?.confirmed}
                onClick={() => void handleGenerateMock("historical_mock")}
              >
                Generate historical mock
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy || !blueprint?.confirmed}
                onClick={() => void handleGenerateMock("ai_mock")}
              >
                Generate AI mock
              </button>
            </div>
          </div>

          {!blueprint?.confirmed && (
            <p className="warning-banner">
              Confirm or adjust the blueprint above before generating a full mock examination. Targeted and past-paper practice remain available below.
            </p>
          )}

          <form
            onSubmit={(e) => void handlePractice(e)}
            style={{ paddingTop: 12, borderTop: "1px solid var(--border-hairline)" }}
          >
            <h5 style={{ fontSize: "var(--text-sm)", marginBottom: 8 }}>Past-paper and targeted practice</h5>
            <div className="exam-filter-grid" style={{ paddingTop: 0 }}>
              <label className="field">
                Practice mode
                <select
                  name="kind"
                  value={practiceKind}
                  onChange={(e) => setPracticeKind(e.target.value as typeof practiceKind)}
                >
                  <option value="original_paper">Original previous-year paper</option>
                  <option value="topic">Topic-specific practice</option>
                  <option value="family">Recurring question family</option>
                  <option value="weak_topics">Weak topics</option>
                  <option value="high_priority">High-priority concepts</option>
                  <option value="mixed">Mixed-topic session</option>
                </select>
              </label>

              {practiceKind === "original_paper" && (
                <label className="field">
                  Past paper
                  <select name="paper_id" required>
                    {analysis.papers.map((paper) => (
                      <option key={paper.id} value={paper.id}>
                        {[paper.year, paper.session, paper.course_code].filter(Boolean).join(" ") || paper.id}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {practiceKind === "topic" && (
                <label className="field">
                  Topics
                  <select name="topic_ids" multiple size={Math.min(4, Math.max(2, analysis.topics.length))}>
                    {analysis.topics.map((topic) => (
                      <option key={topic.id} value={topic.id}>{topic.title}</option>
                    ))}
                  </select>
                </label>
              )}

              {practiceKind === "family" && (
                <label className="field">
                  Question family
                  <select name="family_id" required>
                    {analysis.families.map((family) => (
                      <option key={family.id} value={family.id}>{family.title}</option>
                    ))}
                  </select>
                </label>
              )}

              {practiceKind !== "original_paper" && (
                <label className="field">
                  Question limit
                  <input name="limit" type="number" min={1} max={30} defaultValue={6} />
                </label>
              )}
            </div>
            <div style={{ marginTop: 10 }}>
              <button className="btn btn-secondary btn-sm" disabled={busy}>Assemble practice set</button>
            </div>
          </form>
        </section>
      )}

      {previewExam && !activeSession && (
        <ExamPreview
          exam={previewExam}
          topicTitles={topicTitles}
          busy={busy}
          onStart={() => void handleStartExam(previewExam)}
          onDiscard={() => setPreviewExam(null)}
        />
      )}

      {activeSession && (
        <ActiveSimulation
          session={activeSession}
          remaining={remaining}
          activeQId={activeQId}
          onSelectQ={setActiveQId}
          topicTitles={topicTitles}
          familyTitles={familyTitles}
          context={context}
          busy={busy}
          onSaveResponses={(responses) => void handleSessionAction("save_progress", responses)}
          onAction={(action) => void handleSessionAction(action)}
          onSubmitReview={handleSaveReview}
          onClose={() => setActiveSession(null)}
        />
      )}

      {sessions.length > 0 && (!activeSession || isEnded) && (
        <section aria-labelledby="sim-history-heading">
          <h4 id="sim-history-heading" style={{ marginBottom: 8 }}>Attempt history</h4>
          <ul className="exam-list">
            {sessions.map((item) => (
              <li key={item.id}>
                <div className="course-document-header">
                  <div>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                      <strong>{item.title}</strong>
                      {item.has_review && <span className="badge badge-success">Reviewed</span>}
                    </div>
                    <p className="muted">
                      {modeLabels[item.mode]} · {item.status.replaceAll("_", " ")} ·{" "}
                      {item.attempted_count}/{item.total_questions} attempted ·{" "}
                      {item.selected_marks} selected marks
                      {item.has_review ? " · Reviewed" : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void handleOpenSession(item.id)}
                  >
                    {item.status === "in_progress" || item.status === "paused" ? "Resume session" : "Open review"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function BlueprintPanel({
  blueprint,
  topicTitles,
  context,
  busy,
  onSave,
}: {
  blueprint: ExamBlueprint;
  topicTitles: Map<string, string>;
  context: SourceContext;
  busy: boolean;
  onSave: (payload: {
    analysis_id: string;
    duration_minutes: number;
    total_marks: number;
    sections: BlueprintSection[];
  }) => Promise<void>;
}) {
  const [duration, setDuration] = useState(blueprint.duration_minutes ?? 120);
  const [totalMarks, setTotalMarks] = useState(blueprint.total_marks ?? 30);
  const [sections, setSections] = useState<BlueprintSection[]>(
    blueprint.sections.length
      ? blueprint.sections
      : [
          {
            id: "sec-1",
            title: "Section A",
            selection_mode: "all",
            question_count: 2,
            required_count: 2,
            compulsory_labels: ["1", "2"],
            marks_per_question: 15,
            total_offered_marks: 30,
            total_required_marks: 30,
            slots: [],
          },
        ],
  );

  useEffect(() => {
    setDuration(blueprint.duration_minutes ?? 120);
    setTotalMarks(blueprint.total_marks ?? 30);
    if (blueprint.sections.length) setSections(blueprint.sections);
  }, [blueprint]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prepared = sections.map((sec) => ({
      ...sec,
      slots: [],
      total_required_marks: null,
      total_offered_marks: null,
    }));
    void onSave({
      analysis_id: blueprint.analysis_id,
      duration_minutes: duration,
      total_marks: totalMarks,
      sections: prepared,
    });
  }

  const badgeTone = blueprint.source_kind === "official"
    ? "badge badge-success"
    : blueprint.source_kind === "insufficient"
      ? "badge badge-warn"
      : "badge badge-info";

  return (
    <section className="simulation-banner" aria-labelledby="blueprint-heading">
      <div className="toolbar-between">
        <div>
          <h4 id="blueprint-heading">Examination blueprint</h4>
          <p className="secondary-text">
            <strong>{blueprint.title}</strong> · {sourceKindLabels[blueprint.source_kind]}
          </p>
        </div>
        <span className={badgeTone}>{sourceKindLabels[blueprint.source_kind]}</span>
      </div>

      <dl className="metric-strip">
        <div className="metric-cell">
          <dt className="metric-label">Duration</dt>
          <dd className="metric-value">{blueprint.duration_minutes ? `${blueprint.duration_minutes} min` : "Unspecified"}</dd>
        </div>
        <div className="metric-cell">
          <dt className="metric-label">Total marks</dt>
          <dd className="metric-value">{blueprint.total_marks ?? "Unspecified"}</dd>
        </div>
        <div className="metric-cell">
          <dt className="metric-label">Sections</dt>
          <dd className="metric-value">{blueprint.sections.length}</dd>
        </div>
      </dl>

      {blueprint.notices.length > 0 && (
        <ul className="line-list">
          {blueprint.notices.map((n) => <li key={n} className="secondary-text">{n}</li>)}
        </ul>
      )}

      {blueprint.sections.length > 0 && (
        <ul className="line-list">
          {blueprint.sections.map((sec) => (
            <li key={sec.id}>
              <strong>{sec.title}</strong> ·{" "}
              {sec.selection_mode === "all"
                ? `Answer all ${sec.question_count}`
                : `Answer ${sec.required_count} of ${sec.question_count}`}
              {sec.compulsory_labels.length > 0 ? ` · Compulsory: ${sec.compulsory_labels.join(", ")}` : ""}
              {sec.total_required_marks !== null ? ` · ${sec.total_required_marks} marks` : ""}
            </li>
          ))}
        </ul>
      )}

      {Object.keys(blueprint.question_type_distribution).length > 0 && (
        <p className="muted">
          Question types:{" "}
          {Object.entries(blueprint.question_type_distribution)
            .map(([k, v]) => `${questionKinds[k as keyof typeof questionKinds] ?? k}: ${v}`)
            .join(" · ")}
        </p>
      )}
      {Object.keys(blueprint.topic_marks_distribution).length > 0 && (
        <p className="muted">
          Topic marks weight:{" "}
          {Object.entries(blueprint.topic_marks_distribution)
            .slice(0, 6)
            .map(([tid, m]) => `${topicTitles.get(tid) ?? tid}: ${m}`)
            .join(" · ")}
        </p>
      )}
      <ExamSources refs={blueprint.evidence_sources} context={context} />

      <details>
        <summary>Adjust examination blueprint</summary>
        <form onSubmit={handleSubmit} style={{ marginTop: 10 }}>
          <div className="exam-filter-grid">
            <label className="field">
              Duration (minutes)
              <input
                type="number"
                min={10}
                max={1440}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                required
              />
            </label>
            <label className="field">
              Total marks
              <input
                type="number"
                min={1}
                max={10000}
                step="any"
                value={totalMarks}
                onChange={(e) => setTotalMarks(Number(e.target.value))}
                required
              />
            </label>
          </div>
          {sections.map((sec, idx) => (
            <div key={sec.id} className="exam-filter-grid">
              <label className="field">
                Section title
                <input
                  value={sec.title}
                  onChange={(e) => {
                    const next = [...sections];
                    next[idx] = { ...sec, title: e.target.value };
                    setSections(next);
                  }}
                  required
                />
              </label>
              <label className="field">
                Rule
                <select
                  value={sec.selection_mode}
                  onChange={(e) => {
                    const next = [...sections];
                    const mode = e.target.value as "all" | "choose";
                    next[idx] = {
                      ...sec,
                      selection_mode: mode,
                      required_count: mode === "all" ? sec.question_count : Math.min(sec.required_count, sec.question_count),
                    };
                    setSections(next);
                  }}
                >
                  <option value="all">Answer all</option>
                  <option value="choose">Choose N of M</option>
                </select>
              </label>
              <label className="field">
                Offered questions
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={sec.question_count}
                  onChange={(e) => {
                    const next = [...sections];
                    const qc = Number(e.target.value);
                    next[idx] = {
                      ...sec,
                      question_count: qc,
                      required_count: sec.selection_mode === "all" ? qc : Math.min(sec.required_count, qc),
                    };
                    setSections(next);
                  }}
                />
              </label>
              <label className="field">
                Required questions
                <input
                  type="number"
                  min={1}
                  max={sec.question_count}
                  value={sec.required_count}
                  disabled={sec.selection_mode === "all"}
                  onChange={(e) => {
                    const next = [...sections];
                    next[idx] = { ...sec, required_count: Number(e.target.value) };
                    setSections(next);
                  }}
                />
              </label>
              <label className="field">
                Marks per question
                <input
                  type="number"
                  min={0.5}
                  max={1000}
                  step="any"
                  value={sec.marks_per_question ?? ""}
                  onChange={(e) => {
                    const next = [...sections];
                    next[idx] = { ...sec, marks_per_question: Number(e.target.value) };
                    setSections(next);
                  }}
                />
              </label>
            </div>
          ))}
          <div className="toolbar-row" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                setSections([
                  ...sections,
                  {
                    id: `sec-${sections.length + 1}`,
                    title: `Section ${String.fromCharCode(65 + sections.length)}`,
                    selection_mode: "all",
                    question_count: 1,
                    required_count: 1,
                    compulsory_labels: [],
                    marks_per_question: 10,
                    total_offered_marks: 10,
                    total_required_marks: 10,
                    slots: [],
                  },
                ])
              }
            >
              Add section
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy}>Save adjusted blueprint</button>
          </div>
        </form>
      </details>
    </section>
  );
}

function ExamPreview({
  exam,
  topicTitles,
  busy,
  onStart,
  onDiscard,
}: {
  exam: GeneratedExam;
  topicTitles: Map<string, string>;
  busy: boolean;
  onStart: () => void;
  onDiscard: () => void;
}) {
  return (
    <section
      className={exam.limitation_reason ? "simulation-warning" : "simulation-banner"}
      aria-labelledby="exam-preview-heading"
    >
      <div className="toolbar-between">
        <div>
          <h4 id="exam-preview-heading">{exam.title}</h4>
          <p className="muted">
            {modeLabels[exam.mode]} · {exam.duration_minutes ? `${exam.duration_minutes} min` : "Untimed"} ·{" "}
            {exam.total_marks !== null ? `${exam.total_marks} marks` : "Marks unallocated"}
          </p>
        </div>
        <span className={exam.contains_ai_questions ? "badge badge-accent" : "badge badge-info"}>
          {modeLabels[exam.mode]}
        </span>
      </div>
      <p>{exam.disclaimer}</p>
      {exam.limitation_reason && <p role="alert"><strong>Mock limitation:</strong> {exam.limitation_reason}</p>}
      {exam.validation.semantic_advisory && <p className="muted">{exam.validation.semantic_advisory}</p>}
      <details>
        <summary>
          Validation checks ({exam.validation.checks.filter((c) => c.passed).length}/{exam.validation.checks.length} passed)
        </summary>
        <ul className="line-list">
          {exam.validation.checks.map((check) => (
            <li key={check.name}>
              <strong>{check.passed ? "Pass" : "Fail"}</strong> · {check.name}: {check.detail}
            </li>
          ))}
        </ul>
      </details>
      <ul className="line-list">
        {exam.sections.map((sec) => (
          <li key={sec.id}>
            <strong>{sec.title}</strong> ({sec.questions.length} questions, require {sec.required_count}) —{" "}
            {sec.questions
              .map((q) => `Q${q.label} [${q.topic_ids.map((id) => topicTitles.get(id) ?? id).join(", ")}]`)
              .join("; ")}
          </li>
        ))}
      </ul>
      <div className="toolbar-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onStart}>
          Start examination session
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onDiscard}>
          Cancel
        </button>
      </div>
    </section>
  );
}

function ActiveSimulation({
  session,
  remaining,
  activeQId,
  onSelectQ,
  topicTitles,
  familyTitles,
  context,
  busy,
  onSaveResponses,
  onAction,
  onSubmitReview,
  onClose,
}: {
  session: SimulationSession;
  remaining: number | null;
  activeQId: string;
  onSelectQ: (id: string) => void;
  topicTitles: Map<string, string>;
  familyTitles: Map<string, string>;
  context: SourceContext;
  busy: boolean;
  onSaveResponses: (responses: Record<string, QuestionResponseState>) => void;
  onAction: (action: "pause" | "resume" | "complete" | "time_out") => void;
  onSubmitReview: (payload: {
    outcomes: QuestionReviewInput[];
    time_management_difficulty: boolean;
    time_management_note: string;
    conceptual_weaknesses: string[];
    sync_to_roadmap: boolean;
    use_model: boolean;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const { exam } = session;
  const allQuestions = exam.sections.flatMap((sec) => sec.questions);
  const currentQuestion: ExamQuestion | undefined =
    allQuestions.find((q) => q.id === activeQId) ?? allQuestions[0];
  const currentState: QuestionResponseState | undefined = currentQuestion
    ? session.responses[currentQuestion.id] ?? {
        question_id: currentQuestion.id,
        selected: false,
        attempted: false,
        marked_for_review: false,
        note: "",
      }
    : undefined;

  const isEnded = session.status === "completed" || session.status === "timed_out";

  function toggleField(field: "selected" | "attempted" | "marked_for_review", value: boolean) {
    if (!currentQuestion || !currentState || isEnded) return;
    onSaveResponses({
      ...session.responses,
      [currentQuestion.id]: { ...currentState, [field]: value },
    });
  }

  return (
    <section className="exam-section-stack" aria-labelledby="active-sim-heading">
      <div className="simulation-timer-bar">
        <div>
          <h4 id="active-sim-heading">{exam.title}</h4>
          <p className="muted">{exam.disclaimer}</p>
          <p className="secondary-text">
            Status: <strong>{session.status.replaceAll("_", " ")}</strong> · Selected marks:{" "}
            <strong className="tabular">{session.selected_marks}</strong>
            {exam.total_marks !== null ? ` / ${exam.total_marks}` : ""}
          </p>
        </div>
        <div className="toolbar-row" style={{ alignItems: "center" }}>
          <span className="simulation-timer-clock" data-testid="sim-timer">
            {formatTimer(remaining)}
          </span>
          {session.status === "in_progress" && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onAction("pause")}>
              Pause timer
            </button>
          )}
          {session.status === "paused" && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onAction("resume")}>
              Resume timer
            </button>
          )}
          {!isEnded && (
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onAction("complete")}>
              Complete examination
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Back to generator
          </button>
        </div>
      </div>

      {!session.selection_valid && (
        <div className="simulation-warning" role="status">
          <strong>Selection check:</strong> {session.selection_errors.join(" ")}
        </div>
      )}

      {!isEnded && currentQuestion && currentState && (
        <div className="simulation-workspace">
          <aside className="simulation-nav" aria-label="Question navigator">
            {exam.sections.map((sec) => (
              <div key={sec.id}>
                <div className="toolbar-between">
                  <strong style={{ fontSize: "var(--text-sm)" }}>{sec.title}</strong>
                  <span className="muted">
                    {sec.selection_mode === "all" ? `All ${sec.questions.length}` : `Choose ${sec.required_count}`}
                  </span>
                </div>
                <ul className="simulation-nav-list">
                  {sec.questions.map((q) => {
                    const st = session.responses[q.id];
                    const badges = [
                      q.compulsory ? "C" : null,
                      st?.selected ? "Sel" : null,
                      st?.attempted ? "Done" : null,
                      st?.marked_for_review ? "Rev" : null,
                    ].filter(Boolean);
                    return (
                      <li key={q.id}>
                        <button
                          type="button"
                          className="btn btn-secondary simulation-nav-btn"
                          aria-current={q.id === currentQuestion.id ? "step" : undefined}
                          onClick={() => onSelectQ(q.id)}
                        >
                          <span>Q{q.label} {q.marks !== null ? `(${q.marks})` : ""}</span>
                          <span className="muted">{badges.join(" · ")}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </aside>

          <article className="simulation-question-card">
            <div className="simulation-badges">
              <span className="badge badge-info">Question {currentQuestion.label}</span>
              {currentQuestion.marks !== null && (
                <span className="badge tabular">{currentQuestion.marks} marks</span>
              )}
              {currentQuestion.compulsory && <span className="badge badge-core">Compulsory</span>}
              <span className={currentQuestion.origin === "ai_generated" ? "badge badge-accent" : "badge"}>
                {currentQuestion.origin_label}
              </span>
            </div>

            <p className="exam-question-text">{currentQuestion.text}</p>

            {currentQuestion.subparts.length > 0 && (
              <div>
                {currentQuestion.subparts.map((sub) => (
                  <div key={sub.id} className="simulation-subpart">
                    <strong>({sub.label})</strong> {sub.marks !== null ? `[${sub.marks} marks]` : ""}
                    <p className="exam-question-text">{sub.text}</p>
                  </div>
                ))}
              </div>
            )}

            <p className="muted">
              Topics: {currentQuestion.topic_ids.map((id) => topicTitles.get(id) ?? id).join(", ") || "Unmapped"}
            </p>

            <ExamSources refs={currentQuestion.sources} context={context} />
            {currentQuestion.visual_sources.length > 0 && (
              <details>
                <summary>Diagrams and visual pages in original</summary>
                <ExamSources refs={currentQuestion.visual_sources} context={context} />
              </details>
            )}

            <div className="simulation-paper-bar">
              <p className="muted">
                Solve mathematical derivations and written answers on physical paper. Track your question selection and attempt status below.
              </p>
              <div className="toolbar-row">
                <label className="preparation-checkbox">
                  <input
                    type="checkbox"
                    checked={currentState.selected}
                    disabled={busy || currentQuestion.compulsory}
                    onChange={(e) => toggleField("selected", e.target.checked)}
                  />{" "}
                  Selected for attempt
                </label>
                <label className="preparation-checkbox">
                  <input
                    type="checkbox"
                    checked={currentState.attempted}
                    disabled={busy}
                    onChange={(e) => toggleField("attempted", e.target.checked)}
                  />{" "}
                  Attempted on paper
                </label>
                <label className="preparation-checkbox">
                  <input
                    type="checkbox"
                    checked={currentState.marked_for_review}
                    disabled={busy}
                    onChange={(e) => toggleField("marked_for_review", e.target.checked)}
                  />{" "}
                  Mark for review
                </label>
              </div>
            </div>
          </article>
        </div>
      )}

      {isEnded && (
        <PostExamReviewPanel
          session={session}
          questions={allQuestions}
          topicTitles={topicTitles}
          familyTitles={familyTitles}
          context={context}
          busy={busy}
          onSubmit={onSubmitReview}
        />
      )}
    </section>
  );
}

function PostExamReviewPanel({
  session,
  questions,
  topicTitles,
  familyTitles,
  context,
  busy,
  onSubmit,
}: {
  session: SimulationSession;
  questions: ExamQuestion[];
  topicTitles: Map<string, string>;
  familyTitles: Map<string, string>;
  context: SourceContext;
  busy: boolean;
  onSubmit: (payload: {
    outcomes: QuestionReviewInput[];
    time_management_difficulty: boolean;
    time_management_note: string;
    conceptual_weaknesses: string[];
    sync_to_roadmap: boolean;
    use_model: boolean;
  }) => Promise<void>;
}) {
  function handleReviewForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const outcomes: QuestionReviewInput[] = questions.map((q) => {
      const rawMarks = String(data.get(`marks-${q.id}`) ?? "").trim();
      return {
        question_id: q.id,
        outcome: String(data.get(`outcome-${q.id}`) ?? "unattempted") as ReviewOutcome,
        self_assessed_marks: rawMarks === "" ? null : Number(rawMarks),
        time_spent_minutes: null,
        time_difficulty: data.has(`time-${q.id}`),
        weakness_note: String(data.get(`note-${q.id}`) ?? "").trim(),
        weak_topic_ids: [],
      };
    });
    const conceptualRaw = String(data.get("conceptual_weaknesses") ?? "").trim();
    const conceptual = conceptualRaw ? conceptualRaw.split("\n").map((s) => s.trim()).filter(Boolean) : [];
    void onSubmit({
      outcomes,
      time_management_difficulty: data.has("time_management_difficulty"),
      time_management_note: String(data.get("time_management_note") ?? "").trim(),
      conceptual_weaknesses: conceptual,
      sync_to_roadmap: data.has("sync_to_roadmap"),
      use_model: data.has("use_model"),
    });
  }

  return (
    <section className="simulation-banner" aria-labelledby="post-review-heading">
      <h4 id="post-review-heading">Post-examination review</h4>
      {session.review ? (
        <div className="exam-section-stack">
          <p className="simulation-warning">
            <strong>Self-reported assessment:</strong> {session.review.disclaimer}
          </p>
          <dl className="metric-strip">
            <div className="metric-cell"><dt className="metric-label">Solved</dt><dd className="metric-value">{session.review.solved_count}</dd></div>
            <div className="metric-cell"><dt className="metric-label">Partial</dt><dd className="metric-value">{session.review.partial_count}</dd></div>
            <div className="metric-cell"><dt className="metric-label">Could not solve</dt><dd className="metric-value">{session.review.stuck_count}</dd></div>
            <div className="metric-cell"><dt className="metric-label">Unattempted</dt><dd className="metric-value">{session.review.unattempted_count}</dd></div>
            {session.review.self_reported_marks_earned !== null && (
              <div className="metric-cell">
                <dt className="metric-label">Self-assessed marks</dt>
                <dd className="metric-value">
                  {session.review.self_reported_marks_earned} / {session.review.self_reported_marks_possible}
                </dd>
              </div>
            )}
          </dl>
          {session.review.time_management_difficulty && (
            <p><strong>Time management:</strong> {session.review.time_management_note}</p>
          )}
          {session.review.weak_topic_ids.length > 0 && (
            <p>
              <strong>Weak topics requiring priority adjustment:</strong>{" "}
              {session.review.weak_topic_ids.map((id) => topicTitles.get(id) ?? id).join(", ")}
            </p>
          )}
          {session.review.weak_family_ids.length > 0 && (
            <p>
              <strong>Weak question families:</strong>{" "}
              {session.review.weak_family_ids.map((id) => familyTitles.get(id) ?? id).join(", ")}
            </p>
          )}
          {session.review.conceptual_weaknesses.length > 0 && (
            <div>
              <strong>Conceptual weaknesses</strong>
              <ul className="line-list">{session.review.conceptual_weaknesses.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
          {session.review.recommended_practice.length > 0 && (
            <div>
              <strong>Recommended follow-up practice</strong>
              <ul className="exam-list" style={{ marginTop: 8 }}>
                {session.review.recommended_practice.map((rec) => (
                  <li key={rec.topic_id}>
                    <strong>{rec.topic_title}</strong> · {rec.reason}
                    <ExamSources refs={rec.sources} context={context} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {session.review.synced_to_roadmap && (
            <p className="muted">Practice outcomes synced to Study Roadmap for replanning.</p>
          )}
        </div>
      ) : (
        <form onSubmit={handleReviewForm} className="exam-section-stack">
          <p className="muted">
            Record self-reported outcomes from your physical paper attempt to update weak topics and roadmap priorities.
          </p>
          <ul className="exam-list">
            {questions.map((q) => {
              const st = session.responses[q.id];
              return (
                <li key={q.id}>
                  <strong>Question {q.label}</strong>{" "}
                  <span className="muted">({q.origin_label}{q.marks !== null ? ` · ${q.marks} marks` : ""})</span>
                  <div className="exam-filter-grid">
                    <label className="field">
                      Outcome
                      <select
                        name={`outcome-${q.id}`}
                        defaultValue={st?.attempted ? "solved" : "unattempted"}
                      >
                        {Object.entries(outcomeLabels).map(([val, lbl]) => (
                          <option key={val} value={val}>{lbl}</option>
                        ))}
                      </select>
                    </label>
                    {q.marks !== null && (
                      <label className="field">
                        Self-assessed marks (max {q.marks})
                        <input
                          name={`marks-${q.id}`}
                          type="number"
                          min={0}
                          max={q.marks}
                          step="any"
                        />
                      </label>
                    )}
                    <label className="field">
                      Concept or error note
                      <input name={`note-${q.id}`} maxLength={600} />
                    </label>
                    <label className="preparation-checkbox">
                      <input type="checkbox" name={`time-${q.id}`} /> Time pressure on this question
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="exam-filter-grid">
            <label className="field">
              Time-management note
              <input name="time_management_note" maxLength={600} />
            </label>
            <label className="field">
              Conceptual weaknesses (one per line)
              <textarea name="conceptual_weaknesses" rows={2} />
            </label>
          </div>
          <label className="preparation-checkbox">
            <input type="checkbox" name="time_management_difficulty" /> Overall time-management difficulty
          </label>
          <label className="preparation-checkbox">
            <input type="checkbox" name="sync_to_roadmap" defaultChecked /> Sync outcomes to Study Roadmap
          </label>
          <label className="preparation-checkbox">
            <input type="checkbox" name="use_model" /> Use optional model assistance for weakness summary
          </label>
          <div>
            <button className="btn btn-primary" disabled={busy}>Save post-exam review</button>
          </div>
        </form>
      )}
    </section>
  );
}
