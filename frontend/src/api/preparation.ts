import { parseError } from "./client";
import type { Source, TopicHistory } from "./exams";

export type Depth = "skim" | "core" | "deep_dive" | "practice_intensive";
export type Outcome = "solved" | "partial" | "stuck" | "reviewed";
export type TaskStatus = "completed" | "missed" | "pending";

export interface Settings {
  exam_date: string;
  start_date: string | null;
  timezone: string;
  daily_start: string;
  daily_minutes: number;
  weekday_minutes: Record<string, number>;
  date_minutes: Record<string, number>;
  unavailable_dates: string[];
  session_minutes: number;
}

export interface RevisionSummary {
  id: string;
  parent_id: string | null;
  analysis_id: string;
  number: number;
  created_at: string;
  change_summary: string[];
}

export interface Action {
  category: "understand" | "memorize" | "derive" | "solve" | "check";
  instruction: string;
  completion: string;
  source_ids: number[];
}

export interface PlannedTopic {
  id: string;
  title: string;
  parent_id: string | null;
  academic_importance: number;
  exam_priority: number;
  coverage: string;
  prerequisite_ids: string[];
  historical: TopicHistory;
  preparation_level: number | null;
  target_depth: Depth;
  scheduled_depth: Depth | null;
  status: "comprehensive" | "reduced" | "deferred" | "completed";
  target_minutes: number;
  scheduled_minutes: number;
  credited_minutes: number;
  explanation: string;
  academic_risk: string | null;
  exam_risk: string | null;
  guidance: {
    method: "snapshot" | "assisted";
    sources: Source[];
    actions: Action[];
    complexity: number;
  };
  question_ids: string[];
}

export interface Task {
  id: string;
  date: string;
  start_minute: number;
  minutes: number;
  kind:
    | "study"
    | "practice"
    | "revision"
    | "final_revision"
    | "mock_exam"
    | "mock_review";
  depth: Depth | null;
  topic_ids: string[];
  title: string;
  instructions: string[];
  completion: string;
  sources: Source[];
  question_ids: string[];
}

export interface PracticeQuestion {
  id: string;
  topic_ids: string[];
  label: string;
  year: number | null;
  session: string | null;
  paper_name: string;
  text: string;
  kind: string;
  marks: number | null;
  family_id: string | null;
  family_relation: string | null;
  appearances: number;
  role: "foundation" | "exam_practice" | "method_variant";
  sources: Source[];
}

export interface Day {
  date: string;
  available_minutes: number;
  reserved_spent_minutes: number;
  scheduled_minutes: number;
  tasks: Task[];
}

export interface Schedule {
  as_of: string;
  strategy: "comprehensive" | "balanced" | "high_yield" | "emergency";
  strategy_reason: string;
  available_minutes: number;
  scheduled_minutes: number;
  topics: PlannedTopic[];
  days: Day[];
  questions: PracticeQuestion[];
  warnings: string[];
  exam_insight: string | null;
  exam_insight_sources: Source[];
}

export interface Attempt {
  attempt_id: string;
  question_id: string;
  question_label: string;
  paper_year: number | null;
  topic_ids: string[];
  outcome: Outcome;
  note: string;
  recorded_at: string;
}

export interface TopicProgress {
  topic_id: string;
  title: string;
  completed: boolean;
  confidence: number | null;
}

export interface TaskProgress {
  revision_id: string;
  task: Task;
  status: Exclude<TaskStatus, "pending">;
  actual_minutes: number;
  recorded_on: string;
}

export interface Roadmap {
  revision: RevisionSummary & { settings: Settings; schedule: Schedule };
  today: string;
  topics: TopicProgress[];
  task_progress: TaskProgress[];
  attempts: Attempt[];
  overview: {
    completed_tasks: number;
    total_tasks: number;
    completed_topics: number;
    total_topics: number;
    attempted_questions: number;
    scheduled_questions: number;
    spent_minutes: number;
    remaining_minutes: number;
    missed_tasks: number;
    weak_topic_ids: string[];
    material_coverage: Record<string, number>;
  };
}

export interface CreateRoadmap {
  analysis_id: string;
  settings: Settings;
  previous_revision_id?: string;
  use_model: boolean;
  preparation: Record<string, number>;
  completed_topics: string[];
  include_mock_exams?: number;
  mock_duration_minutes?: number | null;
  include_mock_review_minutes?: number;
  apply_simulation_outcomes?: boolean;
}

const path = (course: string, revision?: string) =>
  "/api/courses/" +
  encodeURIComponent(course) +
  "/roadmaps" +
  (revision ? "/" + encodeURIComponent(revision) : "");

async function json<T>(
  url: string,
  body?: object,
  method = "POST",
): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? undefined
      : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!response.ok) throw new Error(await parseError(response));
  return response.json() as Promise<T>;
}

export const listRoadmaps = (course: string) =>
  json<RevisionSummary[]>(path(course));
export const readRoadmap = (course: string, revision: string) =>
  json<Roadmap>(path(course, revision));
export const saveRoadmap = (course: string, data: CreateRoadmap) =>
  json<Roadmap>(path(course), data);
export const saveTask = (
  course: string,
  revision: string,
  task: string,
  status: TaskStatus,
  actualMinutes?: number,
) =>
  json<Roadmap>(
    path(course, revision) + "/tasks/" + encodeURIComponent(task),
    { status, actual_minutes: actualMinutes },
    "PATCH",
  );
export const saveTopic = (
  course: string,
  revision: string,
  topic: string,
  data: { completed?: boolean; confidence?: number | null },
) =>
  json<Roadmap>(
    path(course, revision) + "/topics/" + encodeURIComponent(topic),
    data,
    "PATCH",
  );
export const logAttempt = (
  course: string,
  revision: string,
  question: string,
  outcome: Outcome,
  note: string,
) =>
  json<Roadmap>(path(course, revision) + "/attempts", {
    attempt_id: crypto.randomUUID(),
    question_id: question,
    outcome,
    note,
  });
export const exportUrl = (
  course: string,
  revision: string,
  format: "markdown" | "json" | "ics",
) => path(course, revision) + "/export?format=" + format;

export const depthLabels: Record<Depth, string> = {
  skim: "Skim",
  core: "Core",
  deep_dive: "Deep Dive",
  practice_intensive: "Practice Intensive",
};
export const outcomeLabels: Record<Outcome, string> = {
  solved: "Solved",
  partial: "Partly solved",
  stuck: "Got stuck",
  reviewed: "Reviewed",
};
