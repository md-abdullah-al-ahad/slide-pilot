import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import App from "@/App";
import type { StudyPlanResponse } from "@/api/types";
import { AppProviders } from "@/providers/AppProviders";

const plan: StudyPlanResponse = {
  id: "sampling-plan",
  title: "Sampling and Reconstruction",
  source_format: "markdown",
  study_mode: "ct_prep",
  retrieval_strategy: "bm25",
  available_minutes: 60,
  total_allocated_minutes: 8,
  created_at: "2026-10-02T11:00:00Z",
  syllabus_text: "Sampling",
  completed_phases: 0,
  total_phases: 1,
  completion_pct: 0,
  remaining_minutes: 8,
  low_confidence_phase_ids: [],
  slide_analyses: [
    {
      slide_no: 1,
      title: "Nyquist rate",
      density_score: 0.52,
      syllabus_score: 0.92,
      depth_tier: "core",
      recommended_minutes: 8,
      allocated_minutes: 8,
      deferred: false,
      reason_tags: ["syllabus_match"],
    },
  ],
  phases: [
    {
      id: "phase-sampling",
      phase_index: 1,
      phase_title: "Sampling limits",
      slide_numbers: [1],
      allocated_minutes: 8,
      primary_depth: "core",
      concepts_to_study: [
        String.raw`Sampling requires \(f_s > 2f_m\).`,
        String.raw`Check \(\invalidMacro{y}\) in the source.`,
      ],
      what_to_focus: "Explain aliasing and compare valid sampling rates.",
      what_to_skim: "Read the historical note.",
      cross_refs: [],
      self_check_questions: ["Why does aliasing occur?"],
      completed: false,
      confidence_rating: null,
    },
  ],
};

function mount(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders>
        <App />
      </AppProviders>
    </MemoryRouter>,
  );
}

it("validates direct upload and time, reports a failed generation, and retries without losing configuration", async () => {
  let resolveFirst: (value: Response) => void = () => {};
  const firstRequest = new Promise<Response>((resolve) => {
    resolveFirst = resolve;
  });
  const requests: FormData[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      if (url === "/api/courses") return Response.json([]);
      if (url === "/api/plans/" + plan.id) return Response.json(plan);
      if (url === "/api/plans/generate") {
        requests.push(init?.body as FormData);
        return requests.length === 1
          ? firstRequest
          : Response.json(plan, { status: 201 });
      }
      throw new Error(String(url));
    }),
  );

  const user = userEvent.setup({ applyAccept: false });
  mount("/ct");
  const generate = await screen.findByRole("button", {
    name: "Generate study plan",
  });
  const fileInput = screen.getByLabelText("Lecture file");
  await user.upload(fileInput, new File(["bad extension"], "deck.zip"));
  expect(screen.getByRole("alert")).toHaveTextContent("Choose a PDF");
  await user.upload(fileInput, new File(["# Sampling"], "deck.md"));
  const minutes = screen.getByRole("spinbutton", {
    name: "Study time (minutes)",
  });
  await user.clear(minutes);
  await user.type(minutes, "5");
  await user.click(generate);
  expect(await screen.findByText("Enter at least 15 minutes.")).toBeVisible();
  expect(requests).toHaveLength(0);
  await user.clear(minutes);
  await user.type(minutes, "60");
  await user.type(
    screen.getByRole("textbox", { name: /Syllabus or examination scope/ }),
    "Sampling",
  );
  await user.dblClick(generate);
  const pending = await screen.findByRole("button", {
    name: "Generating study plan…",
  });
  expect(pending).toBeDisabled();
  expect(requests).toHaveLength(1);
  resolveFirst(
    Response.json(
      { detail: "PDF contains no extractable text." },
      { status: 422 },
    ),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "PDF contains no extractable text.",
  );
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("heading", { name: plan.title }),
  ).toBeVisible();
  expect(requests).toHaveLength(2);
  expect([...requests[1].entries()]).toEqual([
    ["file", expect.objectContaining({ name: "deck.md" })],
    ["syllabus_text", "Sampling"],
    ["available_minutes", "60"],
    ["study_mode", "ct_prep"],
    ["retrieval_strategy", "bm25"],
  ]);
});

it("retains saved phase state when a progress update fails, then uses the persisted retry result", async () => {
  let current = plan;
  const attempts: RequestInit[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      if (url === "/api/courses") return Response.json([]);
      if (url === "/api/plans/" + plan.id) return Response.json(current);
      if (url === "/api/plans/" + plan.id + "/phases/phase-sampling" && init) {
        attempts.push(init);
        if (attempts.length === 1)
          return Response.json(
            { detail: "Could not save progress." },
            { status: 503 },
          );
        current = {
          ...plan,
          completed_phases: 1,
          completion_pct: 100,
          remaining_minutes: 0,
          phases: [{ ...plan.phases[0], completed: true }],
        };
        return Response.json(current);
      }
      throw new Error(String(url));
    }),
  );

  const user = userEvent.setup();
  const initial = mount("/ct/plans/" + plan.id);
  expect(
    await screen.findByRole("heading", { name: "Sampling limits" }),
  ).toBeVisible();
  expect(
    screen.getByText(String.raw`Check \(\invalidMacro{y}\) in the source.`),
  ).toBeVisible();
  expect(initial.container.querySelector(".katex")).toBeInTheDocument();
  await user.click(
    screen.getByRole("checkbox", { name: "Mark phase complete" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not save progress.",
  );
  expect(
    screen.getByRole("checkbox", { name: "Mark phase complete" }),
  ).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() =>
    expect(
      screen.getByRole("checkbox", { name: "Mark phase complete" }),
    ).toBeChecked(),
  );
  expect(attempts[1]).toMatchObject({
    method: "PATCH",
    body: JSON.stringify({ completed: true }),
  });
  initial.unmount();
  mount("/ct/plans/" + plan.id);
  expect(
    await screen.findByRole("checkbox", { name: "Mark phase complete" }),
  ).toBeChecked();
});

it("does not infer a shared lecture source from the plan URL", async () => {
  const requests = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    if (url === "/api/courses")
      return Response.json([{ id: "signals", name: "Signals" }]);
    if (url === "/api/plans/" + plan.id) return Response.json(plan);
    throw new Error(String(url));
  });
  vi.stubGlobal("fetch", requests);
  mount("/ct/plans/" + plan.id + "?course=signals&document=unrelated");
  expect(
    await screen.findByText(/Original file preview unavailable/),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Inspect lecture source" }),
  ).not.toBeInTheDocument();
  expect(
    requests.mock.calls.some(([url]) => String(url).includes("/documents")),
  ).toBe(false);
});
