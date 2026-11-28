import { parseError } from "./client";

export interface Source {
  document_id: string;
  page: number;
  first_line: number | null;
  last_line: number | null;
  quote: string;
}

export type Concept =
  "theoretical" | "mathematical" | "practical" | "unspecified";
export type QuestionKind =
  | "definition"
  | "derivation"
  | "comparison"
  | "numerical"
  | "problem_solving"
  | "theory"
  | "other";
export type Relevance = "current" | "outside" | "uncertain";

export interface TopicEdit {
  title: string;
  parent_id: string | null;
  concept: Concept;
  emphasis: "standard" | "core";
}

export interface Topic extends TopicEdit {
  id: string;
  source: Source;
}

export interface MaterialMatch {
  topic_id: string | null;
  relation:
    "explanation" | "worked_example" | "mention" | "outside" | "uncertain";
  source: Source;
}

export interface Assessment {
  topic_id: string;
  coverage: "complete" | "partial" | "missing" | "uncertain";
  matches: MaterialMatch[];
  academic_importance: number;
  preparation_priority: number;
  academic_components: Record<string, number>;
  priority_components: Record<string, number>;
  evidence: Source[];
  recommendation: string;
}

export interface Paper {
  id: string;
  document_id: string;
  year: number | null;
  session: string | null;
  course_code: string | null;
  course_name: string | null;
  duration_minutes: number | null;
  total_marks: number | null;
  rule: SelectionRule;
  sections: {
    id: string;
    title: string;
    rule: SelectionRule;
    source: Source;
  }[];
  instructions: Source[];
  fields: Record<string, Source>;
  complete: boolean;
  duplicate_of: string | null;
  frequency_eligible: boolean;
  marks_eligible: boolean;
  required_eligible: boolean;
}

interface SelectionRule {
  mode: "all" | "choose" | "unknown";
  required: number | null;
  compulsory: string[];
  source: Source | null;
}

export interface QuestionEdit {
  marks: number | null;
  topic_ids: string[];
  relevance: Relevance;
}

export interface Question extends QuestionEdit {
  id: string;
  paper_id: string;
  section_id: string;
  label: string;
  parent_id: string | null;
  text: string;
  kind: QuestionKind;
  modality: "numerical" | "theory" | "mixed" | "unknown";
  compulsory: boolean | null;
  sources: Source[];
  visual_sources: Source[];
  family_id: string | null;
  mapping_method: string;
}

export interface Family {
  id: string;
  title: string;
  members: {
    question_id: string;
    relation: "representative" | "equivalent" | "method_variant";
    method: "lexical" | "semantic";
  }[];
  appearances: number;
  years: number[];
}

export interface TopicHistory {
  topic_id: string;
  question_count: number;
  papers: number;
  years: number[];
  offered_marks: number;
  required_min: number;
  required_max: number;
  marks_share: number;
  recurring_families: number;
  evidence: Source[];
}

export interface ExamHistory {
  frequency_papers: number;
  marks_papers: number;
  required_papers: number;
  offered_marks: number;
  unallocated_marks: number;
  topic_history: TopicHistory[];
  years: {
    year: number;
    papers: number;
    questions: number;
    offered_marks: number;
    unallocated_marks: number;
    topics: TopicHistory[];
  }[];
  question_types: Record<string, number>;
  modalities: Record<string, number>;
  co_occurrence: [string, string, number][];
  structures: { description: string; paper_ids: string[]; sources: Source[] }[];
  structure_inference: string | null;
}

export interface Notice {
  code: string;
  message: string;
  sources: Source[];
  target: string | null;
}

export interface ScoringPolicy {
  version: string;
  academic_baseline: number;
  syllabus_emphasis: number;
  conceptual_role: number;
  prerequisites: number;
  academic_weight: number;
  historical_marks: number;
  recurrence: number;
  preparation_gap: number;
}

export interface AnalysisResult {
  syllabus_document_id: string;
  syllabus_title: string;
  page_evidence: {
    document_id: string;
    page: number;
    method: string;
    uncertain: boolean;
    visual: boolean;
  }[];
  topics: Topic[];
  prerequisites: {
    topic_id: string;
    prerequisite_id: string;
    source: Source;
  }[];
  topic_assessments: Assessment[];
  outside_material: MaterialMatch[];
  papers: Paper[];
  questions: Question[];
  families: Family[];
  history: ExamHistory;
  notices: Notice[];
  scoring: ScoringPolicy;
  preparation: Record<string, number>;
  insight: {
    text: string;
    question_id: string;
    topic_id: string;
    sources: Source[];
  } | null;
}

export interface Run {
  id: string;
  parent_id: string | null;
  syllabus_document_id: string;
  status: "queued" | "processing" | "ready" | "failed";
  created_at: string;
  error: string | null;
}

export interface Corrections {
  topics?: Record<string, TopicEdit>;
  questions?: Record<string, QuestionEdit>;
  pages?: { document_id: string; page: number; text: string }[];
}

export const questionKinds: Record<QuestionKind, string> = {
  definition: "Definition",
  derivation: "Derivation",
  comparison: "Comparison",
  numerical: "Numerical",
  problem_solving: "Problem solving",
  theory: "Theory",
  other: "Other",
};

const analysisPath = (course: string, run?: string) =>
  "/api/courses/" +
  encodeURIComponent(course) +
  "/analyses" +
  (run ? "/" + encodeURIComponent(run) : "");

async function get<T>(url: string, data?: object): Promise<T> {
  const response = await fetch(
    url,
    data === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  if (!response.ok) throw new Error(await parseError(response));
  return response.json() as Promise<T>;
}

export const listRuns = (course: string) => get<Run[]>(analysisPath(course));
export const getRun = (course: string, run: string) =>
  get<Run>(analysisPath(course, run));
export const getAnalysis = (course: string, run: string) =>
  get<AnalysisResult>(analysisPath(course, run) + "/result");
export const requestAnalysis = (
  course: string,
  syllabus: string,
  preparation: Record<string, number>,
  scoring?: ScoringPolicy,
) =>
  get<Run>(analysisPath(course), {
    syllabus_document_id: syllabus,
    preparation,
    scoring,
  });
export const correctAnalysis = (
  course: string,
  run: string,
  corrections: Corrections,
) => get<Run>(analysisPath(course, run) + "/corrections", corrections);
export const getQuestionBank = (
  course: string,
  run: string,
  query: URLSearchParams,
) =>
  get<{ total: number; items: Question[] }>(
    analysisPath(course, run) + "/questions?" + query.toString(),
  );
