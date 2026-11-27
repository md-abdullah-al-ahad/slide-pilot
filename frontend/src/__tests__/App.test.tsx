import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { StudyPlanResponse } from "../api/types";

const SAMPLE_PLAN: StudyPlanResponse = {
  id: "plan-1",
  title: "Lecture 11: Adversarial Search",
  source_format: "markdown",
  study_mode: "ct_prep",
  retrieval_strategy: "bm25",
  available_minutes: 45,
  total_allocated_minutes: 42,
  created_at: "2026-11-27T17:00:00Z",
  syllabus_text: "Alpha-Beta pruning",
  completed_phases: 0,
  total_phases: 1,
  completion_pct: 0,
  remaining_minutes: 42,
  low_confidence_phase_ids: [],
  slide_analyses: [
    {
      slide_no: 1,
      title: "Title",
      density_score: 0,
      syllabus_score: 0,
      depth_tier: "skip",
      recommended_minutes: 0,
      allocated_minutes: 0,
      deferred: false,
      reason_tags: ["boilerplate"],
    },
    {
      slide_no: 2,
      title: "Alpha-Beta Pruning",
      density_score: 0.85,
      syllabus_score: 1.0,
      depth_tier: "deep_dive",
      recommended_minutes: 16,
      allocated_minutes: 42,
      deferred: false,
      reason_tags: ["formulas", "syllabus_match"],
    },
  ],
  phases: [
    {
      id: "plan-1-p1",
      phase_index: 1,
      phase_title: "Phase 1: Alpha-Beta Pruning",
      slide_numbers: [2],
      allocated_minutes: 42,
      primary_depth: "deep_dive",
      concepts_to_study: ["Alpha-Beta", "Pruning", "Minimax"],
      what_to_focus: "Master alpha >= beta cutoff condition.",
      what_to_skim: "Skim intro motivation bullets.",
      cross_refs: [],
      self_check_questions: ["When does alpha-beta prune?"],
      completed: false,
      confidence_rating: null,
    },
  ],
};

describe("SlidePilot App", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("loads demo plan, updates phase progress, switches tabs, and previews export", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/plans" && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url === "/api/plans/generate") {
        return new Response(JSON.stringify(SAMPLE_PLAN), { status: 201 });
      }
      if (url === "/api/plans/plan-1/phases/plan-1-p1") {
        return new Response(
          JSON.stringify({
            ...SAMPLE_PLAN,
            completed_phases: 1,
            completion_pct: 100,
            remaining_minutes: 0,
            phases: [{ ...SAMPLE_PLAN.phases[0], completed: true, confidence_rating: 4 }],
          }),
          { status: 200 },
        );
      }
      if (url.startsWith("/api/plans/plan-1/export")) {
        return new Response("BEGIN:VCALENDAR\nEND:VCALENDAR\n", { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => expect(screen.getByTestId("load-demo-btn")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("load-demo-btn"));

    await waitFor(() => expect(screen.getByTestId("phase-card-0")).toBeInTheDocument());
    expect(screen.getByTestId("summary-allocated-minutes")).toHaveTextContent("42 / 45 min");

    fireEvent.click(screen.getByTestId("phase-complete-0"));
    await waitFor(() => expect(screen.getByTestId("summary-completion-pct")).toHaveTextContent("100%"));

    fireEvent.click(screen.getByTestId("tab-slides"));
    expect(screen.getByTestId("slide-row-1")).toHaveTextContent("skip");
    expect(screen.getByTestId("slide-row-2")).toHaveTextContent("deep_dive");

    fireEvent.click(screen.getByTestId("tab-export"));
    fireEvent.change(screen.getByTestId("export-format-select"), { target: { value: "ics" } });
    await waitFor(() => expect(screen.getByTestId("export-preview")).toHaveTextContent("BEGIN:VCALENDAR"));
  });
});
