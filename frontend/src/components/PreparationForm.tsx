import { useState } from "react";
import type { FormEvent } from "react";
import type { AnalysisResult } from "../api/exams";
import type { Settings } from "../api/preparation";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export const levels = ["New to topic", "Very weak", "Some familiarity", "Can explain basics", "Can solve typical problems", "Confident"];

function dates(value: string): string[] {
  const values = value.split(/[\s,]+/).filter(Boolean);
  if (values.some((day) => !isoDate.test(day))) throw new Error("Enter unavailable dates as YYYY-MM-DD.");
  return [...new Set(values)].sort();
}

function exceptions(value: string): Record<string, number> {
  const overrides: Record<string, number> = {};
  for (const line of value.split("\n").filter((row) => row.trim())) {
    const [day, hours, excess] = line.trim().split(/\s+/);
    if (!isoDate.test(day) || !hours || excess || !Number.isFinite(Number(hours)) || Number(hours) < 0 || Number(hours) > 12) {
      throw new Error("Enter each date override as YYYY-MM-DD followed by hours from 0 to 12.");
    }
    overrides[day] = Math.round(Number(hours) * 60);
  }
  return overrides;
}

interface MockPlanOptions {
  includeMockExams: number;
  mockDurationMinutes: number | null;
  reviewMinutes: number;
  applySimulationOutcomes: boolean;
}

interface Props {
  settings?: Settings;
  analysis: AnalysisResult;
  busy: boolean;
  onSave: (
    settings: Settings,
    preparation: Record<string, number>,
    completed: string[],
    useModel: boolean,
    mockOptions?: MockPlanOptions,
  ) => void;
}

export function PreparationForm({ settings, analysis, busy, onSave }: Props) {
  const [error, setError] = useState<string | null>(null);
  const timezone = settings?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const values = new FormData(event.currentTarget);
    const text = (key: string) => String(values.get(key) ?? "").trim();
    const minutes = (key: string) => Math.round(Number(text(key)) * 60);
    try {
      const weekly: Record<string, number> = {};
      weekdays.forEach((_, index) => { if (text("weekday-" + index) !== "") weekly[index] = minutes("weekday-" + index); });
      const preparation: Record<string, number> = {};
      for (const topic of analysis.topics) {
        const value = text("level-" + topic.id);
        if (value) preparation[topic.id] = Number(value);
      }
      const mockCount = Number(text("include_mock_exams") || "0");
      const mockDur = text("mock_duration_minutes") ? Number(text("mock_duration_minutes")) : null;
      const revMins = text("include_mock_review_minutes") ? Number(text("include_mock_review_minutes")) : 30;
      onSave({
        exam_date: text("exam_date"), start_date: text("start_date") || null, timezone: text("timezone"),
        daily_start: text("daily_start"), daily_minutes: minutes("hours"), weekday_minutes: weekly,
        date_minutes: exceptions(text("overrides")), unavailable_dates: dates(text("unavailable")),
        session_minutes: Number(text("session_minutes")),
      }, preparation, values.getAll("completed").map(String), values.has("use_model"), {
        includeMockExams: mockCount,
        mockDurationMinutes: mockDur,
        reviewMinutes: revMins,
        applySimulationOutcomes: values.has("apply_simulation_outcomes"),
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Review the preparation settings.");
    }
  }

  return (
    <form onSubmit={submit} className="preparation-form">
      <div className="exam-filter-grid">
        <label className="field">Examination date<input name="exam_date" type="date" defaultValue={settings?.exam_date} required /></label>
        <label className="field">Preparation start (optional)<input name="start_date" type="date" defaultValue={settings?.start_date ?? ""} /></label>
        <label className="field">Study hours per day<input name="hours" type="number" min={0} max={12} step="any"
          defaultValue={(settings?.daily_minutes ?? 120) / 60} required /></label>
        <label className="field">Preferred session (minutes)<input name="session_minutes" type="number" min={10} max={120}
          defaultValue={settings?.session_minutes ?? 40} required /></label>
      </div>
      <details>
        <summary>Availability and calendar options</summary>
        <div className="exam-filter-grid">
          <label className="field">Study start time<input name="daily_start" type="time" defaultValue={(settings?.daily_start ?? "08:00").slice(0, 5)} required /></label>
          <label className="field">Time zone<input name="timezone" defaultValue={timezone} required maxLength={80} /></label>
        </div>
        <fieldset>
          <legend>Hours by weekday</legend>
          <p className="muted">Leave a day blank to use your daily default.</p>
          <div className="exam-filter-grid">
            {weekdays.map((day, index) => {
              const minutes = settings?.weekday_minutes[index];
              return <label className="field" key={day}>{day}
                <input name={"weekday-" + index} type="number" min={0} max={12} step="any" defaultValue={minutes === undefined ? "" : minutes / 60} />
              </label>;
            })}
          </div>
        </fieldset>
        <div className="exam-filter-grid">
          <label className="field">Specific dates and hours
            <textarea name="overrides" rows={3} placeholder="YYYY-MM-DD 1.5"
              defaultValue={Object.entries(settings?.date_minutes ?? {}).map(([day, minutes]) => day + " " + minutes / 60).join("\n")} />
          </label>
          <label className="field">Unavailable dates
            <textarea name="unavailable" rows={3} placeholder="YYYY-MM-DD, one per line" defaultValue={settings?.unavailable_dates.join("\n")} />
          </label>
        </div>
      </details>
      {!settings && <details>
        <summary>Starting preparation by topic</summary>
        <div className="exam-filter-grid">
          {analysis.topics.map((topic) => <fieldset key={topic.id}>
            <legend>{topic.title}</legend>
            <label className="field">Preparation level
              <select name={"level-" + topic.id} defaultValue={analysis.preparation[topic.id] ?? ""}>
                <option value="">Unspecified</option>
                {levels.map((label, index) => <option value={index} key={label}>{label}</option>)}
              </select>
            </label>
            <label className="preparation-checkbox"><input name="completed" type="checkbox" value={topic.id} /> Already completed</label>
          </fieldset>)}
        </div>
      </details>}
      <details>
        <summary>Mock examinations and simulation outcomes</summary>
        <div className="exam-filter-grid">
          <label className="field">Timed mock exams to schedule
            <input name="include_mock_exams" type="number" min={0} max={5} defaultValue={0} />
          </label>
          <label className="field">Mock duration (minutes, optional)
            <input name="mock_duration_minutes" type="number" min={15} max={360} placeholder="From blueprint" />
          </label>
          <label className="field">Post-exam review minutes
            <input name="include_mock_review_minutes" type="number" min={0} max={180} defaultValue={30} />
          </label>
        </div>
        <label className="preparation-checkbox">
          <input name="apply_simulation_outcomes" type="checkbox" defaultChecked /> Apply post-exam simulation weaknesses to topic priorities
        </label>
      </details>
      <label className="preparation-checkbox">
        <input name="use_model" type="checkbox" /> Use optional model guidance for new analysis evidence
      </label>
      {error && <p role="alert" className="error-banner">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>{settings ? "Replan remaining work" : "Generate roadmap"}</button>
    </form>
  );
}
