import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import {
  depthLabels,
  outcomeLabels,
  type PlannedTopic,
  type PracticeQuestion,
  type Roadmap,
  type Task,
} from "@/api/preparation";
import { MathText } from "@/components/shared/MathText";
import { Button } from "@/components/ui/button";
import {
  ActionLink,
  CheckField,
  LevelOptions,
  ExamSection,
  Message,
  Pick,
  TextField,
  disclosureClass,
} from "@/features/final-exam/ExamUi";
import {
  dateLabel,
  examPath,
  humanize,
  minutesLabel,
} from "@/features/final-exam/paths";
import { roadmapQuery } from "@/features/final-exam/queries";
import { SourceEvidence } from "@/features/final-exam/SourceEvidence";
import { PracticeOutcome } from "@/features/question-bank/PracticeOutcome";
import type { ProgressChange } from "./RoadmapWorkspace";

type ViewProps = {
  course: string;
  roadmap: Roadmap;
  disabled: boolean;
  onChange: (value: ProgressChange) => void;
};

function TaskQuestions({
  course,
  roadmap,
  ids,
}: {
  course: string;
  roadmap: Roadmap;
  ids: string[];
}) {
  const byId = new Map(
    roadmap.revision.schedule.questions.map((question) => [
      question.id,
      question,
    ]),
  );
  const questions = ids
    .map((id) => byId.get(id))
    .filter((item) => item !== undefined);
  if (!questions.length) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">
        Recommended historical questions
      </h3>
      <ul className="divide-y border-y">
        {questions.map((question) => (
          <li key={question.id}>
            <details>
              <summary className={disclosureClass}>
                Question {question.label} ·{" "}
                {question.year ?? question.paper_name} ·{" "}
                {humanize(question.role)}
              </summary>
              <RoadmapQuestion
                question={question}
                course={course}
                roadmap={roadmap}
              />
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RoadmapQuestion({
  question,
  course,
  roadmap,
}: {
  question: PracticeQuestion;
  course: string;
  roadmap: Roadmap;
}) {
  const id = roadmap.revision.analysis_id;
  return (
    <div className="flex min-w-0 flex-col gap-2 pb-3">
      <Message>
        {[
          question.session,
          humanize(question.kind),
          question.marks === null ? null : `${question.marks} marks`,
          question.family_relation ? humanize(question.family_relation) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Message>
      <div className="text-sm wrap-anywhere whitespace-pre-wrap">
        <MathText text={question.text} />
      </div>
      <SourceEvidence
        course={course}
        sources={question.sources}
        label="Original question"
      />
      <div className="flex flex-wrap gap-2">
        <ActionLink
          to={examPath(course, "questions", {
            analysis: id,
            question: question.id,
          })}
        >
          Open in question bank
        </ActionLink>
        {question.family_id && (
          <ActionLink
            to={examPath(course, "questions", {
              analysis: id,
              family_id: question.family_id,
            })}
          >
            Related family
          </ActionLink>
        )}
      </div>
      <PracticeOutcome
        course={course}
        roadmap={roadmap}
        question={question.id}
      />
    </div>
  );
}

function TopicControls({
  topic,
  roadmap,
  disabled,
  onChange,
}: Pick<ViewProps, "roadmap" | "disabled" | "onChange"> & {
  topic: PlannedTopic;
}) {
  const progress = roadmap.topics.find((item) => item.topic_id === topic.id);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Pick
        label="Topic confidence"
        value={
          progress
            ? (progress.confidence ?? "")
            : (topic.preparation_level ?? "")
        }
        disabled={disabled}
        onChange={(event) =>
          onChange({
            topic: topic.id,
            changes: {
              confidence:
                event.target.value === "" ? null : Number(event.target.value),
            },
          })
        }
      >
        <LevelOptions />
      </Pick>
      <div className="pb-2">
        <CheckField
          checked={progress?.completed ?? topic.status === "completed"}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              topic: topic.id,
              changes: { completed: event.target.checked },
            })
          }
        >
          Topic complete
        </CheckField>
      </div>
    </div>
  );
}

export function MasterRoadmap({
  course,
  roadmap,
  disabled,
  onChange,
}: ViewProps) {
  const topics = roadmap.revision.schedule.topics;
  const names = new Map(topics.map((topic) => [topic.id, topic.title]));
  const children = new Map<string | null, PlannedTopic[]>();
  for (const topic of topics) {
    const root =
      topic.parent_id && names.has(topic.parent_id) ? topic.parent_id : null;
    const entries = children.get(root) ?? [];
    entries.push(topic);
    children.set(root, entries);
  }
  function renderTopic(topic: PlannedTopic) {
    return (
      <li className="px-3" key={topic.id}>
        <details>
          <summary className={disclosureClass + " flex-wrap"}>
            <span className="min-w-28 flex-1 wrap-anywhere">{topic.title}</span>
            <span className="text-xs font-normal text-muted-foreground tabular-nums">
              {humanize(topic.status)} ·{" "}
              {topic.scheduled_depth
                ? depthLabels[topic.scheduled_depth]
                : depthLabels[topic.target_depth] + " target"}{" "}
              · {topic.scheduled_minutes} min
            </span>
          </summary>
          <div className="flex min-w-0 flex-col gap-3 border-t py-3">
            <Message>
              Academic importance {topic.academic_importance} · Exam priority{" "}
              {topic.exam_priority} · {humanize(topic.coverage)} material
              coverage
            </Message>
            <Message>
              {topic.historical.question_count} historical questions ·{" "}
              {topic.historical.offered_marks} offered marks ·{" "}
              {topic.historical.recurring_families} recurring families
            </Message>
            <p className="text-sm">{topic.explanation}</p>
            <Message>
              {topic.target_minutes} min target · {topic.scheduled_minutes} min
              allotted · {topic.credited_minutes} min credited
            </Message>
            {topic.academic_risk && (
              <p className="border-l-2 pl-2 text-sm">
                Academic risk · {topic.academic_risk}
              </p>
            )}
            {topic.exam_risk && (
              <p className="border-l-2 pl-2 text-sm">
                Exam preparation risk · {topic.exam_risk}
              </p>
            )}
            {topic.prerequisite_ids.length > 0 && (
              <Message>
                Prerequisites ·{" "}
                {topic.prerequisite_ids
                  .map((id) => names.get(id))
                  .filter(Boolean)
                  .join(", ")}
              </Message>
            )}
            <ul className="divide-y rounded-md border">
              {topic.guidance.actions.map((action, index) => (
                <li key={index} className="flex flex-col gap-1.5 px-3 py-2">
                  <h3 className="text-xs font-semibold text-muted-foreground">
                    {humanize(action.category)}
                  </h3>
                  <div className="text-sm wrap-anywhere whitespace-pre-wrap">
                    <MathText text={action.instruction} />
                  </div>
                  <div className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">
                      Done when{" "}
                    </span>
                    <MathText text={action.completion} />
                  </div>
                  <SourceEvidence
                    course={course}
                    sources={action.source_ids.flatMap((id) =>
                      topic.guidance.sources[id]
                        ? [topic.guidance.sources[id]]
                        : [],
                    )}
                  />
                </li>
              ))}
            </ul>
            <SourceEvidence
              course={course}
              sources={topic.guidance.sources}
              label="Study material"
            />
            <TaskQuestions
              course={course}
              roadmap={roadmap}
              ids={topic.question_ids}
            />
            <TopicControls
              topic={topic}
              roadmap={roadmap}
              disabled={disabled}
              onChange={onChange}
            />
          </div>
        </details>
        {children.has(topic.id) && (
          <ul className="ml-3 divide-y border-t border-l">
            {children.get(topic.id)?.map(renderTopic)}
          </ul>
        )}
      </li>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="font-semibold">Master roadmap</h2>
      <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {Object.entries(
          topics.reduce<Record<string, number>>((counts, topic) => {
            counts[topic.status] = (counts[topic.status] ?? 0) + 1;
            return counts;
          }, {}),
        ).map(([status, count]) => (
          <li key={status}>
            {count} {humanize(status).toLowerCase()}
          </li>
        ))}
      </ul>
      <ul className="divide-y rounded-md border">
        {children.get(null)?.map(renderTopic)}
      </ul>
    </div>
  );
}

const timeLabel = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function DailyPlan({ course, roadmap, disabled, onChange }: ViewProps) {
  const [params, setParams] = useSearchParams();
  const [startHour, startMinute] = roadmap.revision.settings.daily_start
    .split(":")
    .map(Number);
  const dayStart = startHour * 60 + startMinute;
  const days = roadmap.revision.schedule.days;
  const index = Math.max(
    0,
    days.findIndex(
      (item) => item.date === (params.get("date") ?? roadmap.today),
    ),
  );
  const day = days[index];
  const task =
    day?.tasks.find((item) => item.id === params.get("task")) ??
    day?.tasks.find(
      (item) =>
        !roadmap.task_progress.some(
          (entry) =>
            entry.revision_id === roadmap.revision.id &&
            entry.task.id === item.id &&
            entry.status === "completed",
        ),
    ) ??
    day?.tasks[0];
  function changeDay(date: string) {
    const next = new URLSearchParams(params);
    next.set("date", date);
    next.delete("task");
    setParams(next);
  }
  function changeTask(id: string) {
    const next = new URLSearchParams(params);
    next.set("task", id);
    next.set("date", day.date);
    setParams(next);
  }
  const records = new Map(
    roadmap.task_progress
      .filter((record) => record.revision_id === roadmap.revision.id)
      .map((record) => [record.task.id, record]),
  );
  if (!day)
    return (
      <Message>
        No study days were scheduled. Adjust the plan to add availability.
      </Message>
    );
  const remaining = day.tasks
    .filter((item) => records.get(item.id)?.status !== "completed")
    .reduce((sum, item) => sum + item.minutes, 0);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="font-semibold">Daily study plan</h2>
        <div className="flex flex-wrap items-end gap-1.5">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Previous study date"
            disabled={index === 0}
            onClick={() => changeDay(days[index - 1].date)}
          >
            <ArrowLeft />
          </Button>
          <Pick
            label="Study date"
            value={day.date}
            onChange={(event) => changeDay(event.target.value)}
          >
            {days.map((entry) => (
              <option value={entry.date} key={entry.date}>
                {dateLabel(entry.date)}
                {entry.date === roadmap.today ? " · Today" : ""}
              </option>
            ))}
          </Pick>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Next study date"
            disabled={index >= days.length - 1}
            onClick={() => changeDay(days[index + 1].date)}
          >
            <ArrowRight />
          </Button>
        </div>
      </div>
      <Message>
        {minutesLabel(day.available_minutes)} available ·{" "}
        {minutesLabel(day.scheduled_minutes)} scheduled ·{" "}
        {minutesLabel(remaining)} of tasks remaining
        {day.reserved_spent_minutes > 0
          ? ` · ${minutesLabel(day.reserved_spent_minutes)} already spent`
          : ""}
      </Message>
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <nav aria-label="Scheduled tasks">
          {day.tasks.length ? (
            <ul className="divide-y rounded-md border">
              {day.tasks.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`flex w-full min-w-0 flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-muted ${task?.id === item.id ? "bg-muted" : ""}`}
                    aria-current={task?.id === item.id ? "step" : undefined}
                    onClick={() => changeTask(item.id)}
                  >
                    <span className="font-medium wrap-anywhere">
                      {item.title}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {timeLabel(dayStart + item.start_minute)} · {item.minutes}{" "}
                      min ·{" "}
                      {humanize(
                        records.get(item.id)?.status ??
                          (item.date < roadmap.today ? "missed" : item.kind),
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Message>No tasks scheduled on this date.</Message>
          )}
        </nav>
        {task && (
          <TaskDetails
            key={task.id}
            course={course}
            roadmap={roadmap}
            task={task}
            disabled={disabled}
            onChange={onChange}
          />
        )}
      </div>
    </div>
  );
}

function TaskDetails({
  course,
  roadmap,
  task,
  disabled,
  onChange,
}: ViewProps & { task: Task }) {
  const record = roadmap.task_progress.find(
    (row) => row.revision_id === roadmap.revision.id && row.task.id === task.id,
  );
  return (
    <article className="flex min-w-0 flex-col gap-3">
      <header className="border-b pb-2">
        <Message>
          {humanize(task.kind)} · {task.minutes} min
          {task.depth ? ` · ${depthLabels[task.depth]}` : ""}
        </Message>
        <h3 className="text-lg font-semibold tracking-tight wrap-anywhere">
          {task.title}
        </h3>
      </header>
      <ol className="list-decimal pl-5 text-sm leading-relaxed">
        {task.instructions.map((instruction, index) => (
          <li key={index} className="mb-1 wrap-anywhere whitespace-pre-wrap">
            <MathText text={instruction} />
          </li>
        ))}
      </ol>
      <p className="text-sm">
        <strong>Done when </strong>
        <MathText text={task.completion} />
      </p>
      <SourceEvidence
        course={course}
        sources={task.sources}
        label="Study material"
      />
      <TaskQuestions
        course={course}
        roadmap={roadmap}
        ids={task.question_ids}
      />
      {(task.kind === "mock_exam" || task.kind === "mock_review") && (
        <div>
          <ActionLink
            to={examPath(course, "practice", {
              analysis: roadmap.revision.analysis_id,
              view: task.kind === "mock_exam" ? "mocks" : "history",
            })}
          >
            {task.kind === "mock_exam"
              ? "Open mock examinations"
              : "Open attempt history"}
          </ActionLink>
        </div>
      )}
      <form
        className="flex flex-wrap items-end gap-2 border-t pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const minutes = String(data.get("actual_minutes") ?? "");
          onChange({
            task: task.id,
            status: "completed",
            minutes: minutes ? Number(minutes) : undefined,
          });
        }}
      >
        <TextField
          label="Time spent (minutes)"
          name="actual_minutes"
          type="number"
          min={0}
          max={720}
          step={1}
          defaultValue={
            record?.status === "completed"
              ? record.actual_minutes
              : task.minutes
          }
          disabled={disabled}
        />
        <Button type="submit" size="sm" disabled={disabled} className="mb-0.5">
          {record?.status === "completed"
            ? "Update time spent"
            : "Mark task complete"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="mb-0.5"
          onClick={() =>
            onChange({ task: task.id, status: record ? "pending" : "missed" })
          }
        >
          {record ? "Reset task status" : "Mark task missed"}
        </Button>
      </form>
      {record && (
        <Message>
          {humanize(record.status)}
          {record.status === "completed"
            ? ` · ${record.actual_minutes} min spent`
            : ""}
        </Message>
      )}
    </article>
  );
}

export function ProgressView({
  course,
  roadmap,
  disabled,
  onChange,
}: ViewProps) {
  const { overview, revision } = roadmap;
  const weak = revision.schedule.topics.filter((topic) =>
    overview.weak_topic_ids.includes(topic.id),
  );
  const attempts = [...roadmap.attempts].reverse();
  const revisionProgress = roadmap.task_progress.filter(
    (entry) =>
      entry.revision_id !== revision.id && entry.status === "completed",
  );
  const priorId = revision.parent_id ?? "";
  const prior = useQuery({
    ...roadmapQuery(course, priorId),
    enabled: Boolean(priorId),
  });
  const revisionTasks = revision.schedule.days
    .flatMap((day) => day.tasks)
    .filter((task) =>
      ["revision", "final_revision", "mock_review"].includes(task.kind),
    );
  const completedRevisionTasks = new Set(
    roadmap.task_progress
      .filter(
        (item) =>
          item.revision_id === revision.id && item.status === "completed",
      )
      .map((item) => item.task.id),
  );
  const scheduledAttempts = new Set(
    revision.schedule.days.flatMap((day) =>
      day.tasks.flatMap((task) => task.question_ids),
    ),
  );
  const attemptedScheduled = new Set(
    roadmap.attempts
      .filter(
        (item) =>
          item.outcome !== "reviewed" &&
          scheduledAttempts.has(item.question_id),
      )
      .map((item) => item.question_id),
  ).size;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold">Preparation progress</h2>
        <dl className="grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt>Study tasks</dt>
            <dd className="text-muted-foreground">
              {overview.completed_tasks}/{overview.total_tasks} complete ·{" "}
              {overview.missed_tasks} missed
            </dd>
          </div>
          <div>
            <dt>Topic completion</dt>
            <dd className="text-muted-foreground">
              {overview.completed_topics}/{overview.total_topics} topics
            </dd>
          </div>
          <div>
            <dt>Question practice</dt>
            <dd className="text-muted-foreground">
              {attemptedScheduled}/{overview.scheduled_questions} scheduled
              questions attempted · {overview.attempted_questions} unique
              attempted overall
            </dd>
          </div>
          <div>
            <dt>Study time</dt>
            <dd className="text-muted-foreground">
              {minutesLabel(overview.spent_minutes)} spent ·{" "}
              {minutesLabel(overview.remaining_minutes)} available remaining
            </dd>
          </div>
          {revisionTasks.length > 0 && (
            <div>
              <dt>Revision sessions</dt>
              <dd className="text-muted-foreground">
                {
                  revisionTasks.filter((task) =>
                    completedRevisionTasks.has(task.id),
                  ).length
                }
                /{revisionTasks.length} complete
              </dd>
            </div>
          )}
          <div>
            <dt>Material coverage</dt>
            <dd className="text-muted-foreground">
              {Object.entries(overview.material_coverage)
                .map(([key, value]) => `${value} ${key}`)
                .join(" · ")}
            </dd>
          </div>
        </dl>
      </div>
      {revision.change_summary.length > 0 && (
        <ExamSection title="Revision changes">
          <ul className="list-disc pl-5 text-sm">
            {revision.change_summary.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
          {priorId && (
            <details>
              <summary className={disclosureClass}>
                Compare topic allocations
              </summary>
              {prior.isPending ? (
                <Message>Loading previous revision…</Message>
              ) : prior.isError ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Message error>{prior.error.message}</Message>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void prior.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              ) : (
                <RevisionComparison
                  before={prior.data.revision.schedule.topics}
                  after={revision.schedule.topics}
                />
              )}
            </details>
          )}
          {revisionProgress.length > 0 && (
            <details>
              <summary className={disclosureClass}>
                Preserved completed work · {revisionProgress.length} tasks
              </summary>
              <ul className="divide-y">
                {revisionProgress.map((item) => (
                  <li
                    key={item.revision_id + item.task.id}
                    className="py-1.5 text-sm"
                  >
                    {item.task.title} · {item.actual_minutes} min ·{" "}
                    {dateLabel(item.recorded_on)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </ExamSection>
      )}
      <ExamSection
        title="Weak topics"
        action={
          weak.length > 0 && (
            <ActionLink
              to={examPath(course, "practice", {
                analysis: revision.analysis_id,
                kind: "weak_topics",
                view: "practice",
              })}
            >
              Practice weak topics
            </ActionLink>
          )
        }
      >
        {weak.length ? (
          <ul className="divide-y rounded-md border">
            {weak.map((topic) => (
              <li
                key={topic.id}
                className="flex flex-wrap items-end justify-between gap-2 px-3 py-2"
              >
                <span className="font-medium wrap-anywhere">{topic.title}</span>
                <TopicControls
                  topic={topic}
                  roadmap={roadmap}
                  disabled={disabled}
                  onChange={onChange}
                />
              </li>
            ))}
          </ul>
        ) : (
          <Message>
            No weak topics identified from the current practice and confidence
            records.
          </Message>
        )}
      </ExamSection>
      <ExamSection title="Question practice history">
        {!attempts.length && <Message>No question outcomes recorded.</Message>}
        <ul className="divide-y empty:hidden">
          {attempts.map((item) => (
            <li key={item.attempt_id} className="py-2 text-sm">
              <div className="flex flex-wrap justify-between gap-1">
                <Link
                  className="font-medium hover:underline"
                  to={examPath(course, "questions", {
                    analysis: revision.analysis_id,
                    question: item.question_id,
                  })}
                >
                  Question {item.question_label}
                  {item.paper_year ? ` · ${item.paper_year}` : ""}
                </Link>
                <span className="text-muted-foreground">
                  {outcomeLabels[item.outcome]} · {dateLabel(item.recorded_at)}
                </span>
              </div>
              {item.note && (
                <p className="wrap-anywhere text-muted-foreground">
                  {item.note}
                </p>
              )}
            </li>
          ))}
        </ul>
      </ExamSection>
    </div>
  );
}

function RevisionComparison({
  before,
  after,
}: {
  before: PlannedTopic[];
  after: PlannedTopic[];
}) {
  const old = new Map(before.map((topic) => [topic.id, topic]));
  const changed = after.filter((topic) => {
    const previous = old.get(topic.id);
    return (
      !previous ||
      previous.scheduled_minutes !== topic.scheduled_minutes ||
      previous.status !== topic.status ||
      previous.exam_priority !== topic.exam_priority ||
      previous.scheduled_depth !== topic.scheduled_depth
    );
  });
  const current = new Set(after.map((topic) => topic.id));
  const removed = before.filter((topic) => !current.has(topic.id));
  if (!changed.length && !removed.length)
    return <Message>Topic allocations and priorities stayed the same.</Message>;
  return (
    <ul className="divide-y rounded-md border">
      {changed.map((topic) => {
        const previous = old.get(topic.id);
        return (
          <li className="px-3 py-2 text-sm" key={topic.id}>
            <p className="font-medium wrap-anywhere">{topic.title}</p>
            <Message>
              {previous
                ? `${previous.scheduled_minutes} → ${topic.scheduled_minutes} min · ${humanize(previous.status)} → ${humanize(topic.status)}`
                : `New in this revision · ${topic.scheduled_minutes} min · ${humanize(topic.status)}`}
            </Message>
            {previous && previous.exam_priority !== topic.exam_priority && (
              <Message>
                Exam priority {previous.exam_priority} → {topic.exam_priority}
              </Message>
            )}
            {previous && previous.scheduled_depth !== topic.scheduled_depth && (
              <Message>
                {previous.scheduled_depth
                  ? depthLabels[previous.scheduled_depth]
                  : "Unscheduled"}{" "}
                →{" "}
                {topic.scheduled_depth
                  ? depthLabels[topic.scheduled_depth]
                  : "Unscheduled"}
              </Message>
            )}
          </li>
        );
      })}
      {removed.map((topic) => (
        <li key={topic.id} className="px-3 py-2 text-sm">
          {topic.title} · absent from the updated analysis
        </li>
      ))}
    </ul>
  );
}
