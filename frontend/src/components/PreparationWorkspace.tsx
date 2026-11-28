import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { AnalysisResult } from "../api/exams";
import { depthLabels, exportUrl, listRoadmaps, logAttempt, outcomeLabels, readRoadmap, saveRoadmap, saveTask, saveTopic } from "../api/preparation";
import type { Outcome, PlannedTopic, PracticeQuestion, RevisionSummary, Roadmap, Settings, Task, TaskProgress, TaskStatus } from "../api/preparation";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";
import { levels, PreparationForm } from "./PreparationForm";
import "../preparation.css";

const tabs = [["overview", "Overview"], ["master", "Master roadmap"], ["daily", "Daily study plan"], ["progress", "Progress and replanning"]] as const;
type Tab = typeof tabs[number][0];

const hours = (minutes: number) => (minutes / 60).toLocaleString(undefined, { maximumFractionDigits: 1 }) + " h";
const titleCase = (value: string) => value[0].toUpperCase() + value.slice(1).replaceAll("_", " ");
const dateLabel = (day: string) => new Date(day + "T12:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

export function PreparationWorkspace({ context, analysisId, analysis }: {
  context: SourceContext; analysisId: string; analysis: AnalysisResult;
}) {
  const [revisions, setRevisions] = useState<RevisionSummary[]>([]);
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generation, reload] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const items = await listRoadmaps(context.courseId);
        const latest = items[0] ? await readRoadmap(context.courseId, items[0].id) : null;
        if (active) { setRevisions(items); setRoadmap(latest); }
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "The roadmap could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [context.courseId, generation]);

  async function update(work: () => Promise<Roadmap>, newRevision = false) {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      setRoadmap(result);
      if (newRevision) {
        setRevisions((old) => [result.revision, ...old.filter((item) => item.id !== result.revision.id)]);
        setTab("overview");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The change could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  function generate(
    settings: Settings,
    preparation: Record<string, number>,
    completed: string[],
    useModel: boolean,
    mockOptions?: {
      includeMockExams: number;
      mockDurationMinutes: number | null;
      reviewMinutes: number;
      applySimulationOutcomes: boolean;
    },
  ) {
    void update(() => saveRoadmap(context.courseId, {
      analysis_id: analysisId, settings, preparation, completed_topics: completed, use_model: useModel,
      previous_revision_id: roadmap?.revision.id,
      include_mock_exams: mockOptions?.includeMockExams ?? 0,
      mock_duration_minutes: mockOptions?.mockDurationMinutes ?? null,
      include_mock_review_minutes: mockOptions?.reviewMinutes ?? 30,
      apply_simulation_outcomes: mockOptions?.applySimulationOutcomes ?? true,
    }), true);
  }

  const writable = Boolean(roadmap && roadmap.revision.id === revisions[0]?.id);
  const disabled = busy || !writable;
  const recordTask = (task: Task, state: TaskStatus, minutes?: number) => {
    if (roadmap) void update(() => saveTask(context.courseId, roadmap.revision.id, task.id, state, minutes));
  };
  const recordTopic = (topic: PlannedTopic, edit: { completed?: boolean; confidence?: number | null }) => {
    if (roadmap) void update(() => saveTopic(context.courseId, roadmap.revision.id, topic.id, edit));
  };
  const recordQuestion = (question: string, outcome: Outcome, note: string) => {
    if (roadmap) void update(() => logAttempt(context.courseId, roadmap.revision.id, question, outcome, note));
  };

  return (
    <section className="preparation" aria-labelledby="preparation-heading">
      <h3 id="preparation-heading">Study roadmap</h3>
      {error && <div className="error-banner" role="alert">
        <p>{error}</p>
        <button className="btn btn-secondary" onClick={() => { setError(null); setLoading(true); reload((value) => value + 1); }}>
          Reload roadmap
        </button>
      </div>}
      {loading && <p role="status">Loading preparation…</p>}
      {!loading && !roadmap && !error && <PreparationForm analysis={analysis} busy={busy} onSave={generate} />}
      {busy && <p role="status">Saving preparation…</p>}
      {roadmap && (
        <>
          <div className="preparation-toolbar">
            <label className="field">Roadmap revision
              <select value={roadmap.revision.id} disabled={busy} onChange={(event) => {
                const selected = event.target.value;
                void update(() => readRoadmap(context.courseId, selected));
              }}>
                {revisions.map((item) => <option key={item.id} value={item.id}>Revision {item.number}{item.id === revisions[0]?.id ? " · Current" : ""}</option>)}
              </select>
            </label>
            <div className="course-controls" aria-label="Download study roadmap">
              <a className="btn btn-secondary" href={exportUrl(context.courseId, roadmap.revision.id, "markdown")}>Markdown</a>
              <a className="btn btn-secondary" href={exportUrl(context.courseId, roadmap.revision.id, "json")}>JSON</a>
              <a className="btn btn-secondary" href={exportUrl(context.courseId, roadmap.revision.id, "ics")}>Calendar</a>
            </div>
          </div>
          {!writable && <p className="muted">This is an earlier schedule. Study and question history includes activity recorded across revisions.</p>}
          {writable && roadmap.revision.analysis_id !== analysisId && (
            <p className="muted">This roadmap uses an earlier analysis. Replan to use the currently selected evidence.</p>
          )}
          <nav className="exam-nav" aria-label="Preparation views">
            {tabs.map(([key, label]) => <button className="btn btn-secondary" aria-pressed={tab === key} key={key} onClick={() => setTab(key)}>{label}</button>)}
          </nav>
          {tab === "overview" && <Overview roadmap={roadmap} context={context} onNavigate={setTab} />}
          {tab === "master" && <Master roadmap={roadmap} context={context} disabled={disabled} updateTopic={recordTopic} record={recordQuestion} />}
          {tab === "daily" && <Daily roadmap={roadmap} context={context} disabled={disabled} updateTask={recordTask} record={recordQuestion} />}
          {tab === "progress" && <>
            <ProgressHistory roadmap={roadmap} />
            {writable && <div className="preparation-settings">
              <h4>Adjust availability and replan</h4>
              <PreparationForm key={roadmap.revision.id + analysisId} settings={roadmap.revision.settings} analysis={analysis} busy={busy} onSave={generate} />
            </div>}
          </>}
        </>
      )}
    </section>
  );
}

function Overview({ roadmap, context, onNavigate }: { roadmap: Roadmap; context: SourceContext; onNavigate: (tab: Tab) => void }) {
  const { overview, revision } = roadmap;
  const { schedule } = revision;
  const active = new Set(roadmap.task_progress.filter((item) => item.revision_id === revision.id).map((item) => item.task.id));
  const upcoming = schedule.days.filter((day) => day.date >= roadmap.today).flatMap((day) => day.tasks).filter((task) => !active.has(task.id)).slice(0, 5);
  const priority = [...schedule.topics].filter((topic) => topic.status !== "completed")
    .sort((left, right) => right.exam_priority - left.exam_priority).slice(0, 5);
  const gaps = schedule.topics.filter((topic) => ["missing", "partial", "uncertain"].includes(topic.coverage));
  const days = Math.max(0, Math.round((Date.parse(revision.settings.exam_date) - Date.parse(roadmap.today)) / 86400000));
  return (
    <section aria-labelledby="preparation-overview">
      <h4 id="preparation-overview">Preparation overview</h4>
      <p><strong>{titleCase(schedule.strategy)}</strong> · {schedule.strategy_reason}</p>
      <dl className="preparation-metrics">
        <div><dt>Days before exam</dt><dd>{days}</dd></div>
        <div><dt>Available time remaining</dt><dd>{hours(overview.remaining_minutes)}</dd></div>
        <div><dt>Study tasks completed</dt><dd>{overview.completed_tasks}/{overview.total_tasks}</dd></div>
        <div><dt>Topics marked complete</dt><dd>{overview.completed_topics}/{overview.total_topics}</dd></div>
        <div><dt>Past questions attempted</dt><dd>{overview.attempted_questions}</dd></div>
        <div><dt>Topic material coverage</dt><dd>{overview.material_coverage.complete ?? 0}/{overview.total_topics} complete</dd></div>
      </dl>
      <h4>Upcoming study tasks</h4>
      {upcoming.length ? <ul>{upcoming.map((task) => <li key={task.id}>{dateLabel(task.date)} · {task.title} · {task.minutes} min</li>)}</ul>
        : <p className="muted">There are no pending study tasks on upcoming days.</p>}
      {upcoming.length > 0 && <button className="btn btn-primary" onClick={() => onNavigate("daily")}>Open daily study plan</button>}
      <h4>Highest exam priorities</h4>
      <ul>{priority.map((topic) => <li key={topic.id}>{topic.title} · {topic.exam_priority} · {titleCase(topic.status)}</li>)}</ul>
      {gaps.length > 0 && <details><summary>Syllabus material gaps ({gaps.length})</summary>
        <ul>{gaps.map((topic) => <li key={topic.id}>{topic.title} · {titleCase(topic.coverage)}</li>)}</ul>
      </details>}
      {schedule.exam_insight && <><h4>Examination insight</h4><p>{schedule.exam_insight}</p>
        <ExamSources refs={schedule.exam_insight_sources} context={context} /></>}
      {schedule.warnings.length > 0 && <details open><summary>Schedule and evidence notes</summary>
        <ul>{schedule.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
      </details>}
    </section>
  );
}

interface ContentProps {
  roadmap: Roadmap;
  context: SourceContext;
  disabled: boolean;
  record: (question: string, outcome: Outcome, note: string) => void;
}

function Master({ roadmap, context, disabled, record, updateTopic }: ContentProps & {
  updateTopic: (topic: PlannedTopic, edit: { completed?: boolean; confidence?: number | null }) => void;
}) {
  const { topics, questions } = roadmap.revision.schedule;
  const names = new Map(topics.map((topic) => [topic.id, topic.title]));
  const byQuestion = new Map(questions.map((question) => [question.id, question]));
  const progress = new Map(roadmap.topics.map((item) => [item.topic_id, item]));
  return (
    <section aria-labelledby="master-roadmap">
      <h4 id="master-roadmap">Master study roadmap</h4>
      <p className="muted">Study prerequisites first. Each deferred or reduced topic shows what remains at risk.</p>
      <ol className="exam-list preparation-list">
        {topics.map((topic) => {
          const tracked = progress.get(topic.id);
          const chosen = topic.scheduled_depth ?? topic.target_depth;
          return <li key={topic.id}>
            <details>
              <summary>{topic.title}{topic.parent_id ? " · " + names.get(topic.parent_id) : ""} · {depthLabels[chosen]} · {topic.scheduled_minutes} min · {titleCase(topic.status)}</summary>
              <p>{topic.explanation}</p>
              <dl className="exam-counts">
                <div><dt>Academic importance</dt><dd>{topic.academic_importance}</dd></div>
                <div><dt>Exam priority</dt><dd>{topic.exam_priority}</dd></div>
                <div><dt>Historical frequency</dt><dd>{topic.historical.papers} papers</dd></div>
                <div><dt>Historical offered marks</dt><dd>{topic.historical.offered_marks}</dd></div>
                <div><dt>Recurring families</dt><dd>{topic.historical.recurring_families}</dd></div>
                <div><dt>Work credited</dt><dd>{topic.credited_minutes} min</dd></div>
              </dl>
              {topic.prerequisite_ids.length > 0 && <p>Prerequisites · {topic.prerequisite_ids.map((id) => names.get(id) ?? "Unresolved topic").join(", ")}</p>}
              {topic.academic_risk && <p><strong>Academic risk</strong> · {topic.academic_risk}</p>}
              {topic.exam_risk && <p><strong>Exam risk</strong> · {topic.exam_risk}</p>}
              <ol className="preparation-actions">{topic.guidance.actions.map((action, index) => <li key={index}>
                <p><strong>{titleCase(action.category)}</strong> · {action.instruction}</p>
                <p className="muted">Completion check · {action.completion}</p>
                <ExamSources refs={action.source_ids.map((id) => topic.guidance.sources[id]).filter(Boolean)} context={context} />
              </li>)}</ol>
              <ExamSources refs={topic.guidance.sources} context={context} />
              <div className="course-controls">
                <label className="preparation-checkbox">
                  <input type="checkbox" checked={tracked?.completed ?? false} disabled={disabled}
                    onChange={(event) => updateTopic(topic, { completed: event.target.checked })} /> Mark topic complete
                </label>
                <label className="field">Topic confidence
                  <select aria-label={"Topic confidence for " + topic.title} value={(tracked ? tracked.confidence : topic.preparation_level) ?? ""}
                    disabled={disabled} onChange={(event) => updateTopic(topic, { confidence: event.target.value ? Number(event.target.value) : null })}>
                    <option value="">Unspecified</option>{levels.map((label, index) => <option key={label} value={index}>{label}</option>)}
                  </select>
                </label>
              </div>
              {topic.question_ids.map((key) => byQuestion.get(key)).filter((item): item is PracticeQuestion => item !== undefined)
                .map((question) => <Question key={question.id} question={question} context={context} disabled={disabled} record={record} />)}
              {topic.question_ids.length === 0 && <p className="muted">No verified past question is recommended for this topic.</p>}
            </details>
          </li>;
        })}
      </ol>
    </section>
  );
}

function Daily({ roadmap, context, disabled, record, updateTask }: ContentProps & {
  updateTask: (task: Task, status: TaskStatus, minutes?: number) => void;
}) {
  const { revision, today } = roadmap;
  const [selected, setSelected] = useState<string | null>(null);
  const tracked = new Map(roadmap.task_progress.filter((item) => item.revision_id === revision.id).map((item) => [item.task.id, item]));
  const questions = new Map(revision.schedule.questions.map((item) => [item.id, item]));
  const day = revision.schedule.days.find((item) => item.date === selected)
    ?? revision.schedule.days.find((item) => item.date >= today && item.tasks.some((task) => !tracked.has(task.id)))
    ?? revision.schedule.days[0];
  return (
    <section aria-labelledby="daily-study">
      <h4 id="daily-study">Daily study plan</h4>
      {!day && <p className="muted">No study dates remain before the exam.</p>}
      {day && <>
        <label className="field preparation-day">Study date
          <select value={day.date} onChange={(event) => setSelected(event.target.value)}>
            {revision.schedule.days.map((item) => <option key={item.date} value={item.date}>{dateLabel(item.date)} · {item.scheduled_minutes} min planned</option>)}
          </select>
        </label>
        <p>
          {day.available_minutes} minutes available · {day.date < today ? 0 : day.tasks.filter((task) => !tracked.has(task.id)).reduce((sum, task) => sum + task.minutes, 0)} minutes of work remaining
        </p>
        {!day.tasks.length && <p className="muted">{day.available_minutes ? "No tasks were scheduled for this day." : "This date is unavailable."}</p>}
        <ol className="exam-list preparation-list">
          {day.tasks.map((task) => <li key={task.id}>
            <TaskCard task={task} progress={tracked.get(task.id)} datePassed={day.date < today} context={context}
              disabled={disabled} update={updateTask} />
            {task.question_ids.map((key) => questions.get(key)).filter((item): item is PracticeQuestion => item !== undefined)
              .map((question) => <Question key={question.id} question={question} context={context} disabled={disabled} record={record} />)}
          </li>)}
        </ol>
      </>}
    </section>
  );
}

function TaskCard({ task, progress, datePassed, context, disabled, update }: {
  task: Task; progress?: TaskProgress; datePassed: boolean; context: SourceContext; disabled: boolean;
  update: (task: Task, status: TaskStatus, minutes?: number) => void;
}) {
  const status = progress?.status ?? (datePassed ? "missed" : "pending");
  function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    update(task, "completed", Number(new FormData(event.currentTarget).get("actual_minutes")));
  }
  return (
    <article>
      <h4>{task.title}</h4>
      <p className="muted">{task.minutes} min · {titleCase(task.kind)}{task.depth ? " · " + depthLabels[task.depth] : ""} · {titleCase(status)}</p>
      <ol>{task.instructions.map((item, index) => <li key={index}>{item}</li>)}</ol>
      <p><strong>Completion check</strong> · {task.completion}</p>
      <ExamSources refs={task.sources} context={context} />
      {status === "completed" ? <div className="course-controls">
        <p>{progress?.actual_minutes} minutes logged</p>
        <button className="btn btn-secondary" disabled={disabled} onClick={() => update(task, "pending")}>Undo completion</button>
      </div> : <form className="course-controls" onSubmit={complete}>
        <label className="field">Minutes spent
          <input type="number" min={0} max={720} name="actual_minutes" defaultValue={task.minutes} required />
        </label>
        <button className="btn btn-primary" disabled={disabled}>Mark task complete</button>
        {status !== "missed" && <button type="button" className="btn btn-secondary" disabled={disabled}
          onClick={() => update(task, "missed")}>Mark missed</button>}
        {progress?.status === "missed" && <button type="button" className="btn btn-secondary" disabled={disabled}
          onClick={() => update(task, "pending")}>Clear missed status</button>}
      </form>}
    </article>
  );
}

function Question({ question, context, disabled, record }: {
  question: PracticeQuestion; context: SourceContext; disabled: boolean;
  record: (question: string, outcome: Outcome, note: string) => void;
}) {
  function attempt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    record(question.id, values.get("outcome") as Outcome, String(values.get("note")));
  }
  return (
    <details>
      <summary>Question {question.label} · {question.year ?? question.paper_name} · {titleCase(question.role)}</summary>
      <p className="muted">{titleCase(question.kind)}{question.marks === null ? "" : " · " + question.marks + " marks"}
        {question.session ? " · " + question.session : ""}
        {question.appearances ? " · " + question.appearances + " sittings in this family" : ""}</p>
      <p className="exam-question-text">{question.text}</p>
      <ExamSources refs={question.sources} context={context} />
      <form className="course-controls" onSubmit={attempt}>
        <label className="field">Question outcome<select name="outcome">
          {Object.entries(outcomeLabels).map(([outcome, label]) => <option key={outcome} value={outcome}>{label}</option>)}
        </select></label>
        <label className="field">What needs review? (optional)<input name="note" maxLength={600} /></label>
        <button className="btn btn-secondary" disabled={disabled}>Log question practice</button>
      </form>
    </details>
  );
}

function ProgressHistory({ roadmap }: { roadmap: Roadmap }) {
  const { overview, revision } = roadmap;
  const names = new Map(revision.schedule.topics.map((topic) => [topic.id, topic.title]));
  return (
    <section aria-labelledby="study-progress">
      <h4 id="study-progress">Study and practice progress</h4>
      <p>{overview.completed_tasks} of {overview.total_tasks} tasks complete · {overview.missed_tasks} missed · {hours(overview.spent_minutes)} studied</p>
      <p>{overview.completed_topics} of {overview.total_topics} topics marked complete · {overview.attempted_questions} distinct questions attempted</p>
      {overview.weak_topic_ids.length > 0 && <p><strong>Weak topics</strong> · {overview.weak_topic_ids.map((id) => names.get(id)).join(", ")}</p>}
      <details open><summary>Revision {revision.number} changes</summary><ul>{revision.change_summary.map((item) => <li key={item}>{item}</li>)}</ul></details>
      {roadmap.task_progress.length > 0 && <details>
        <summary>Study activity ({roadmap.task_progress.length})</summary>
        <ul>{[...roadmap.task_progress].reverse().map((entry) => <li key={entry.revision_id + entry.task.id}>
          {dateLabel(entry.task.date)} · {entry.task.title} · {entry.status === "completed" ? entry.actual_minutes + " minutes completed" : "Missed"}
        </li>)}</ul>
      </details>}
      {roadmap.attempts.length > 0 && <details open>
        <summary>Question practice history ({roadmap.attempts.length})</summary>
        <ul>{[...roadmap.attempts].reverse().map((item) => <li key={item.attempt_id}>
          Question {item.question_label} · {item.paper_year ?? "Year unavailable"} · {outcomeLabels[item.outcome]}
          {item.note ? " · " + item.note : ""}
        </li>)}</ul>
      </details>}
    </section>
  );
}
