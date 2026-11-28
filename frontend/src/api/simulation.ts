import { parseError } from "./client";
import type { QuestionKind, Source } from "./exams";

export type BlueprintSourceKind =
  "official" | "historically_inferred" | "adjusted" | "insufficient";
export type PaperOrigin =
  | "original_paper"
  | "topic_practice"
  | "family_practice"
  | "weak_topics_practice"
  | "high_priority_practice"
  | "mixed_practice"
  | "historical_mock"
  | "ai_mock"
  | "practice_fallback";
export type SessionStatus =
  "in_progress" | "paused" | "completed" | "timed_out";
export type ReviewOutcome = "solved" | "partial" | "stuck" | "unattempted";

export interface BlueprintSlot {
  label: string;
  marks: number | null;
  compulsory: boolean;
  subparts: {
    label: string;
    marks: number | null;
    preferred_kind: QuestionKind | null;
  }[];
  preferred_topic_ids: string[];
  preferred_kind: QuestionKind | null;
}

export interface BlueprintSection {
  id: string;
  title: string;
  selection_mode: "all" | "choose";
  question_count: number;
  required_count: number;
  compulsory_labels: string[];
  marks_per_question: number | null;
  total_offered_marks: number | null;
  total_required_marks: number | null;
  slots: BlueprintSlot[];
}

export interface ExamBlueprint {
  id: string;
  analysis_id: string;
  title: string;
  source_kind: BlueprintSourceKind;
  origin_kind: "official" | "historically_inferred" | "insufficient";
  confirmed: boolean;
  duration_minutes: number | null;
  total_marks: number | null;
  sections: BlueprintSection[];
  topic_marks_distribution: Record<string, number>;
  question_type_distribution: Record<string, number>;
  evidence_sources: Source[];
  supporting_paper_ids: string[];
  notices: string[];
}

export interface ExamSubpart {
  id: string;
  label: string;
  text: string;
  marks: number | null;
  kind: QuestionKind;
  modality: "theory" | "numerical" | "mixed" | "unknown";
  topic_ids: string[];
  sources: Source[];
  visual_sources: Source[];
}

export interface ExamQuestion {
  id: string;
  section_id: string;
  label: string;
  text: string;
  marks: number | null;
  compulsory: boolean;
  kind: QuestionKind;
  modality: "theory" | "numerical" | "mixed" | "unknown";
  topic_ids: string[];
  family_id: string | null;
  origin: "historical" | "ai_generated";
  origin_label: string;
  source_question_id: string | null;
  subparts: ExamSubpart[];
  sources: Source[];
  visual_sources: Source[];
}

export interface ExamSectionSpec {
  id: string;
  title: string;
  selection_mode: "all" | "choose";
  required_count: number;
  compulsory_labels: string[];
  required_marks: number | null;
  questions: ExamQuestion[];
}

export interface ValidationReport {
  valid: boolean;
  semantic_checked: boolean;
  semantic_advisory: string | null;
  checks: { name: string; passed: boolean; detail: string }[];
  errors: string[];
  warnings: string[];
}

export interface GeneratedExam {
  id: string;
  analysis_id: string;
  blueprint_id: string | null;
  mode: PaperOrigin;
  title: string;
  duration_minutes: number | null;
  total_marks: number | null;
  is_mock: boolean;
  contains_ai_questions: boolean;
  disclaimer: string;
  sections: ExamSectionSpec[];
  validation: ValidationReport;
  fallback_for_mode: "historical_mock" | "ai_mock" | null;
  limitation_reason: string | null;
  created_at: string;
}

export interface QuestionResponseState {
  question_id: string;
  selected: boolean;
  attempted: boolean;
  marked_for_review: boolean;
  note: string;
}

export interface QuestionReviewInput {
  question_id: string;
  outcome: ReviewOutcome;
  self_assessed_marks: number | null;
  time_spent_minutes: number | null;
  time_difficulty: boolean;
  weakness_note: string;
  weak_topic_ids: string[];
}

export interface PostExamReview {
  recorded_at: string;
  assessment_basis: "self_reported";
  disclaimer: string;
  outcomes: QuestionReviewInput[];
  self_reported_marks_earned: number | null;
  self_reported_marks_possible: number | null;
  solved_count: number;
  partial_count: number;
  stuck_count: number;
  unattempted_count: number;
  time_management_difficulty: boolean;
  time_management_note: string;
  conceptual_weaknesses: string[];
  weak_topic_ids: string[];
  weak_family_ids: string[];
  concepts_to_revise: string[];
  recommended_practice: {
    topic_id: string;
    topic_title: string;
    reason: string;
    question_ids: string[];
    sources: Source[];
  }[];
  priority_adjustments: Record<string, string>;
  synced_to_roadmap: boolean;
  guidance_method: "deterministic" | "assisted";
}

export interface SimulationSession {
  id: string;
  course_id: string;
  analysis_id: string;
  exam_id: string;
  exam: GeneratedExam;
  status: SessionStatus;
  duration_seconds: number | null;
  elapsed_seconds: number;
  remaining_seconds: number | null;
  started_at: string;
  last_resumed_at: string | null;
  completed_at: string | null;
  responses: Record<string, QuestionResponseState>;
  selected_marks: number;
  selection_valid: boolean;
  selection_errors: string[];
  review: PostExamReview | null;
}

export interface SessionSummary {
  id: string;
  exam_id: string;
  analysis_id: string;
  title: string;
  mode: PaperOrigin;
  status: SessionStatus;
  is_mock: boolean;
  contains_ai_questions: boolean;
  duration_minutes: number | null;
  total_marks: number | null;
  selected_marks: number;
  attempted_count: number;
  total_questions: number;
  has_review: boolean;
  started_at: string;
  completed_at: string | null;
}

const basePath = (courseId: string, tail = "") =>
  "/api/courses/" + encodeURIComponent(courseId) + "/simulations" + tail;

async function request<T>(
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

export const getBlueprint = (courseId: string, analysisId: string) =>
  request<ExamBlueprint>(
    basePath(
      courseId,
      "/blueprint?analysis_id=" + encodeURIComponent(analysisId),
    ),
  );

export const adjustBlueprint = (
  courseId: string,
  payload: {
    analysis_id: string;
    title?: string;
    duration_minutes: number;
    total_marks: number;
    sections: BlueprintSection[];
    topic_marks_distribution?: Record<string, number>;
    question_type_distribution?: Record<string, number>;
  },
) => request<ExamBlueprint>(basePath(courseId, "/blueprint"), payload, "PUT");

export const createPractice = (
  courseId: string,
  payload: {
    analysis_id: string;
    kind:
      | "original_paper"
      | "topic"
      | "family"
      | "weak_topics"
      | "high_priority"
      | "mixed";
    paper_id?: string;
    topic_ids?: string[];
    family_id?: string;
    limit?: number;
    duration_minutes?: number;
  },
) => request<GeneratedExam>(basePath(courseId, "/practice"), payload);

export const createMock = (
  courseId: string,
  payload: {
    analysis_id: string;
    mode: "historical_mock" | "ai_mock";
    blueprint_id?: string;
    use_model?: boolean;
    allow_practice_fallback?: boolean;
  },
) => request<GeneratedExam>(basePath(courseId, "/mocks"), payload);

export type ExamSummary = Pick<
  GeneratedExam,
  | "id"
  | "analysis_id"
  | "mode"
  | "title"
  | "is_mock"
  | "contains_ai_questions"
  | "duration_minutes"
  | "total_marks"
  | "created_at"
> & { question_count: number };

export const listExams = (courseId: string) =>
  request<ExamSummary[]>(basePath(courseId, "/exams"));
export const getExam = (courseId: string, examId: string) =>
  request<GeneratedExam>(
    basePath(courseId, "/exams/" + encodeURIComponent(examId)),
  );

export const listSessions = (courseId: string) =>
  request<SessionSummary[]>(basePath(courseId, "/sessions"));

export const startSession = (courseId: string, examId: string) =>
  request<SimulationSession>(basePath(courseId, "/sessions"), {
    exam_id: examId,
  });

export const getSession = (courseId: string, sessionId: string) =>
  request<SimulationSession>(
    basePath(courseId, "/sessions/" + encodeURIComponent(sessionId)),
  );

export const updateSession = (
  courseId: string,
  sessionId: string,
  payload: {
    action: "save_progress" | "pause" | "resume" | "complete" | "time_out";
    responses?: Record<string, QuestionResponseState>;
    elapsed_seconds?: number;
  },
) =>
  request<SimulationSession>(
    basePath(courseId, "/sessions/" + encodeURIComponent(sessionId)),
    payload,
    "PATCH",
  );

export const submitReview = (
  courseId: string,
  sessionId: string,
  payload: {
    outcomes: QuestionReviewInput[];
    time_management_difficulty: boolean;
    time_management_note: string;
    conceptual_weaknesses: string[];
    sync_to_roadmap: boolean;
    use_model: boolean;
  },
) =>
  request<SimulationSession>(
    basePath(
      courseId,
      "/sessions/" + encodeURIComponent(sessionId) + "/review",
    ),
    payload,
  );
