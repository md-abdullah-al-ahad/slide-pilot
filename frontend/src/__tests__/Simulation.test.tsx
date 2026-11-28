import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisResult } from "../api/exams";
import type { ExamBlueprint, GeneratedExam, SimulationSession } from "../api/simulation";
import { SimulationWorkspace } from "../components/SimulationWorkspace";

const ANALYSIS: AnalysisResult = {
  syllabus_document_id: "syl-1",
  syllabus_title: "Signals Syllabus",
  page_evidence: [],
  topics: [
    {
      id: "t-1",
      title: "Sampling",
      parent_id: null,
      concept: "mathematical",
      emphasis: "core",
      source: { document_id: "syl-1", page: 1, first_line: 1, last_line: 1, quote: "Sampling" },
    },
  ],
  prerequisites: [],
  topic_assessments: [],
  outside_material: [],
  papers: [
    {
      id: "p-1",
      document_id: "doc-p1",
      year: 2024,
      session: "Spring",
      course_code: "EXM 210",
      course_name: "Signals",
      duration_minutes: 120,
      total_marks: 30,
      rule: { mode: "all", required: null, compulsory: [], source: null },
      sections: [],
      instructions: [],
      fields: {},
      complete: true,
      duplicate_of: null,
      frequency_eligible: true,
      marks_eligible: true,
      required_eligible: true,
    },
  ],
  questions: [],
  families: [],
  history: {
    frequency_papers: 1,
    marks_papers: 1,
    required_papers: 1,
    offered_marks: 30,
    unallocated_marks: 0,
    topic_history: [],
    years: [],
    question_types: {},
    modalities: {},
    co_occurrence: [],
    structures: [],
    structure_inference: null,
  },
  notices: [],
  scoring: { version: "phase2-v1" },
  preparation: {},
  insight: null,
};

const BLUEPRINT: ExamBlueprint = {
  id: "bp-1",
  analysis_id: "run-1",
  title: "Historically Inferred Blueprint",
  source_kind: "historically_inferred",
  origin_kind: "historically_inferred",
  confirmed: true,
  duration_minutes: 120,
  total_marks: 30,
  sections: [
    {
      id: "sec-1",
      title: "Section A",
      selection_mode: "all",
      question_count: 1,
      required_count: 1,
      compulsory_labels: ["1"],
      marks_per_question: 30,
      total_offered_marks: 30,
      total_required_marks: 30,
      slots: [],
    },
  ],
  topic_marks_distribution: { "t-1": 30 },
  question_type_distribution: { numerical: 1 },
  evidence_sources: [],
  supporting_paper_ids: ["p-1"],
  notices: ["Historically inferred from 1 verified sitting."],
};

const MOCK_EXAM: GeneratedExam = {
  id: "exam-1",
  analysis_id: "run-1",
  blueprint_id: "bp-1",
  mode: "historical_mock",
  title: "Historical Mock Exam · Signals Syllabus",
  duration_minutes: 120,
  total_marks: 30,
  is_mock: true,
  contains_ai_questions: false,
  disclaimer: "Historical-question mock examination.",
  sections: [
    {
      id: "sec-1",
      title: "Section A",
      selection_mode: "all",
      required_count: 1,
      compulsory_labels: ["1"],
      required_marks: 30,
      questions: [
        {
          id: "eq-1",
          section_id: "sec-1",
          label: "1",
          text: "Compute the sampling frequency for x = 7.",
          marks: 30,
          compulsory: true,
          kind: "numerical",
          modality: "numerical",
          topic_ids: ["t-1"],
          family_id: null,
          origin: "historical",
          origin_label: "2024 Spring · Q1",
          source_question_id: "q-1",
          subparts: [],
          sources: [{ document_id: "doc-p1", page: 1, first_line: 3, last_line: 3, quote: "Compute" }],
          visual_sources: [],
        },
      ],
    },
  ],
  validation: { valid: true, semantic_checked: false, semantic_advisory: null, checks: [], errors: [], warnings: [] },
  fallback_for_mode: null,
  limitation_reason: null,
  created_at: "2026-11-28T10:00:00Z",
};

const SESSION: SimulationSession = {
  id: "sess-1",
  course_id: "c-1",
  analysis_id: "run-1",
  exam_id: "exam-1",
  exam: MOCK_EXAM,
  status: "in_progress",
  duration_seconds: 7200,
  elapsed_seconds: 0,
  remaining_seconds: 7200,
  started_at: "2026-11-28T10:00:00Z",
  last_resumed_at: "2026-11-28T10:00:00Z",
  completed_at: null,
  responses: {
    "eq-1": { question_id: "eq-1", selected: true, attempted: false, marked_for_review: false, note: "" },
  },
  selected_marks: 30,
  selection_valid: true,
  selection_errors: [],
  review: null,
};

describe("SimulationWorkspace", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("inspects blueprint, generates mock, runs timed simulation, and submits self-reported review", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/blueprint")) return new Response(JSON.stringify(BLUEPRINT), { status: 200 });
      if (url.endsWith("/sessions") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith("/mocks")) return new Response(JSON.stringify(MOCK_EXAM), { status: 200 });
      if (url.endsWith("/sessions") && init?.method === "POST") {
        return new Response(JSON.stringify(SESSION), { status: 200 });
      }
      if (url.endsWith("/sessions/sess-1") && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({ ...SESSION, status: "completed", completed_at: "2026-11-28T11:00:00Z" }),
          { status: 200 },
        );
      }
      if (url.endsWith("/review")) {
        return new Response(
          JSON.stringify({
            ...SESSION,
            status: "completed",
            review: {
              recorded_at: "2026-11-28T11:05:00Z",
              assessment_basis: "self_reported",
              disclaimer: "Self-reported only.",
              outcomes: [],
              self_reported_marks_earned: 24,
              self_reported_marks_possible: 30,
              solved_count: 1,
              partial_count: 0,
              stuck_count: 0,
              unattempted_count: 0,
              time_management_difficulty: false,
              time_management_note: "",
              conceptual_weaknesses: [],
              weak_topic_ids: [],
              weak_family_ids: [],
              concepts_to_revise: [],
              recommended_practice: [],
              priority_adjustments: {},
              synced_to_roadmap: true,
              guidance_method: "deterministic",
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SimulationWorkspace
        context={{ courseId: "c-1", documents: new Map() }}
        analysisId="run-1"
        analysis={ANALYSIS}
      />,
    );

    await waitFor(() => expect(screen.getByText("Historically Inferred Blueprint")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Generate historical mock" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Start examination session" })).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Start examination session" }));
    await waitFor(() => expect(screen.getByTestId("sim-timer")).toHaveTextContent("2:00:00"));
    expect(screen.getByText("Compute the sampling frequency for x = 7.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Complete examination" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save post-exam review" })).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Save post-exam review" }));
    await waitFor(() => expect(screen.getByText(/Self-reported only/i)).toBeInTheDocument());
  });
});
