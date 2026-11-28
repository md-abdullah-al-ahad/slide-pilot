import { useState, type FormEvent } from "react";
import { z } from "zod";
import type { AnalysisResult } from "@/api/exams";
import type { CreateRoadmap, Roadmap } from "@/api/preparation";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  CheckField,
  LevelOptions,
  Field,
  Message,
  Pick,
  TextArea,
  TextField,
  disclosureClass,
  gridFields,
} from "@/features/final-exam/ExamUi";

const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const hoursSchema = z.coerce.number().finite().min(0).max(12);
const dateSchema = z.iso.date();
const limits = z.object({
  exam_date: dateSchema,
  start_date: dateSchema.nullable(),
  timezone: z.string().min(1).max(80),
  daily_start: z.iso.time({ precision: -1 }),
  session_minutes: z.number().int().min(10).max(120),
});

export function RoadmapForm({
  analysisId,
  analysis,
  existing,
  pending,
  error,
  onSave,
}: {
  analysisId: string;
  analysis: AnalysisResult;
  existing?: Roadmap;
  pending: boolean;
  error?: string;
  onSave: (data: CreateRoadmap) => void;
}) {
  const [invalid, setInvalid] = useState("");
  const settings = existing?.revision.settings;
  const mock =
    existing?.revision.schedule.days
      .flatMap((day) => day.tasks)
      .filter((task) => task.kind === "mock_exam") ?? [];
  const mockReview = existing?.revision.schedule.days
    .flatMap((day) => day.tasks)
    .find((task) => task.kind === "mock_review");
  const progress = new Map(
    existing?.topics.map((topic) => [topic.topic_id, topic]),
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    const minutes = (raw: string) => Math.round(hoursSchema.parse(raw) * 60);
    setInvalid("");
    try {
      const fields = limits.parse({
        exam_date: value("exam_date"),
        start_date: value("start_date") || null,
        timezone: value("timezone"),
        daily_start: value("daily_start"),
        session_minutes: Number(value("session_minutes")),
      });
      new Intl.DateTimeFormat(undefined, { timeZone: fields.timezone });
      if (fields.start_date && fields.start_date > fields.exam_date)
        throw new Error(
          "Preparation must start on or before the examination date.",
        );
      const weekly: Record<string, number> = {};
      weekdays.forEach((_, index) => {
        const raw = value("weekday-" + index);
        if (raw !== "") weekly[index] = minutes(raw);
      });
      const dateMinutes: Record<string, number> = {};
      for (const line of value("overrides")
        .split("\n")
        .filter((row) => row.trim())) {
        const [day, hours, extra] = line.trim().split(/\s+/);
        if (!dateSchema.safeParse(day).success || hours === undefined || extra)
          throw new Error(
            "Enter each override as YYYY-MM-DD followed by study hours.",
          );
        dateMinutes[day] = minutes(hours);
      }
      const unavailableDates = [
        ...new Set(
          value("unavailable")
            .split(/[\s,]+/)
            .filter(Boolean),
        ),
      ];
      if (unavailableDates.some((day) => !dateSchema.safeParse(day).success))
        throw new Error("Enter unavailable dates as YYYY-MM-DD.");
      const daily = minutes(value("hours"));
      const [hour, minute] = fields.daily_start.split(":").map(Number);
      if (
        Math.max(
          daily,
          ...Object.values(weekly),
          ...Object.values(dateMinutes),
        ) >
        1440 - 60 * hour - minute
      )
        throw new Error(
          "The study hours and start time must fit before local midnight.",
        );
      const preparation: Record<string, number> = {};
      for (const topic of analysis.topics) {
        const raw = value("level-" + topic.id);
        if (raw !== "") preparation[topic.id] = Number(raw);
      }
      onSave({
        analysis_id: analysisId,
        previous_revision_id: existing?.revision.id,
        settings: {
          ...fields,
          daily_minutes: daily,
          weekday_minutes: weekly,
          date_minutes: dateMinutes,
          unavailable_dates: unavailableDates,
        },
        preparation,
        completed_topics: data.getAll("completed").map(String),
        use_model: data.has("use_model"),
        include_mock_exams: Number(value("include_mock_exams")),
        mock_duration_minutes: value("mock_duration_minutes")
          ? Number(value("mock_duration_minutes"))
          : null,
        include_mock_review_minutes: Number(
          value("include_mock_review_minutes"),
        ),
        apply_simulation_outcomes: data.has("apply_simulation_outcomes"),
      });
    } catch (failure) {
      setInvalid(
        failure instanceof z.ZodError
          ? "Check the dates, time, and study hours. Study hours must be between 0 and 12."
          : failure instanceof RangeError
            ? "Enter a valid IANA time zone, such as Asia/Dhaka or UTC."
            : failure instanceof Error
              ? failure.message
              : "Review the preparation settings.",
      );
    }
  }

  return (
    <form className="flex max-w-3xl flex-col gap-2" onSubmit={submit}>
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
        <div className={gridFields}>
          <TextField
            label="Examination date"
            type="date"
            name="exam_date"
            defaultValue={settings?.exam_date}
            required
          />
          <TextField
            label="Preparation start (optional)"
            type="date"
            name="start_date"
            defaultValue={settings?.start_date ?? ""}
          />
          <TextField
            label="Study hours per day"
            type="number"
            name="hours"
            min={0}
            max={12}
            step="any"
            defaultValue={(settings?.daily_minutes ?? 120) / 60}
            required
          />
        </div>
        <details className="border-y">
          <summary className={disclosureClass}>
            Availability and calendar options
          </summary>
          <div className="flex flex-col gap-3 pb-3">
            <div className={gridFields}>
              <TextField
                label="Study start time"
                type="time"
                name="daily_start"
                defaultValue={(settings?.daily_start ?? "08:00").slice(0, 5)}
                required
              />
              <TextField
                label="Time zone"
                name="timezone"
                defaultValue={
                  settings?.timezone ??
                  Intl.DateTimeFormat().resolvedOptions().timeZone ??
                  "UTC"
                }
                maxLength={80}
                required
              />
              <TextField
                label="Preferred session (minutes)"
                type="number"
                name="session_minutes"
                min={10}
                max={120}
                defaultValue={settings?.session_minutes ?? 40}
                required
              />
            </div>
            <Message>
              Leave weekday overrides blank to use your daily default.
            </Message>
            <div className={gridFields}>
              {weekdays.map((day, index) => (
                <TextField
                  label={day + " hours"}
                  name={"weekday-" + index}
                  type="number"
                  min={0}
                  max={12}
                  step="any"
                  key={day}
                  defaultValue={
                    settings?.weekday_minutes[index] === undefined
                      ? ""
                      : settings.weekday_minutes[index] / 60
                  }
                />
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Specific dates and hours">
                <TextArea
                  name="overrides"
                  rows={3}
                  placeholder="YYYY-MM-DD 1.5"
                  defaultValue={Object.entries(settings?.date_minutes ?? {})
                    .map(([date, value]) => `${date} ${value / 60}`)
                    .join("\n")}
                />
              </Field>
              <Field label="Unavailable dates">
                <TextArea
                  name="unavailable"
                  rows={3}
                  placeholder="YYYY-MM-DD, one per line"
                  defaultValue={settings?.unavailable_dates.join("\n")}
                />
              </Field>
            </div>
          </div>
        </details>
        <details className="border-b">
          <summary className={disclosureClass}>
            Starting preparation by topic
          </summary>
          <ul className="divide-y">
            {analysis.topics.map((topic) => {
              const record = progress.get(topic.id);
              return (
                <li
                  key={topic.id}
                  className="flex flex-wrap items-end justify-between gap-2 py-2"
                >
                  <span className="min-w-32 flex-1 text-sm font-medium wrap-anywhere">
                    {topic.title}
                  </span>
                  <Pick
                    label={`Preparation level · ${topic.title}`}
                    name={"level-" + topic.id}
                    defaultValue={
                      (record
                        ? record.confidence
                        : analysis.preparation[topic.id]) ?? ""
                    }
                  >
                    <LevelOptions />
                  </Pick>
                  <CheckField
                    name="completed"
                    value={topic.id}
                    defaultChecked={record?.completed}
                  >
                    Already completed
                  </CheckField>
                </li>
              );
            })}
          </ul>
        </details>
        <details className="border-b">
          <summary className={disclosureClass}>Mock exams and review</summary>
          <div className="flex flex-col gap-3 pb-3">
            <div className={gridFields}>
              <TextField
                label="Timed mock exams to schedule"
                name="include_mock_exams"
                type="number"
                min={0}
                max={5}
                defaultValue={mock.length}
                required
              />
              <TextField
                label="Mock duration (minutes, optional)"
                name="mock_duration_minutes"
                type="number"
                min={15}
                max={360}
                placeholder="From blueprint"
                defaultValue={mock[0]?.minutes}
              />
              <TextField
                label="Post-exam review minutes"
                name="include_mock_review_minutes"
                type="number"
                min={0}
                max={180}
                defaultValue={mockReview?.minutes ?? 30}
                required
              />
            </div>
            <CheckField name="apply_simulation_outcomes" defaultChecked>
              Apply post-exam weaknesses when prioritizing remaining work
            </CheckField>
          </div>
        </details>
        <CheckField name="use_model">
          Use optional model guidance for new analysis evidence
        </CheckField>
      </fieldset>
      {invalid && <Message error>{invalid}</Message>}
      {error && <Message error>{error}</Message>}
      <Button
        className="self-start"
        disabled={pending || !analysis.topics.length}
      >
        {pending ? (
          <>
            <Spinner aria-hidden="true" /> Saving roadmap…
          </>
        ) : existing ? (
          "Replan remaining work"
        ) : (
          "Generate roadmap"
        )}
      </Button>
    </form>
  );
}
