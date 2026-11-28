import { expect, it, vi } from "vitest";
import {
  exportPlanText,
  generatePlan,
  updatePhaseProgress,
} from "@/api/client";
import { ctDocumentUrl, getPages, originalDocumentUrl } from "@/api/courses";
import { createMock, startSession, updateSession } from "@/api/simulation";

it("preserves the CT demo, phase progress, and calendar export contracts", async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id: "plan-1" }, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ id: "plan-1", completion_pct: 100 }))
    .mockResolvedValueOnce(new Response("BEGIN:VCALENDAR\nEND:VCALENDAR\n"));
  vi.stubGlobal("fetch", fetchMock);
  await generatePlan({
    sampleId: "adversarial_search_demo",
    syllabusText: "Alpha-Beta pruning",
    availableMinutes: 45,
    studyMode: "ct_prep",
    retrievalStrategy: "bm25",
  });
  const [path, request] = fetchMock.mock.calls[0];
  expect(path).toBe("/api/plans/generate");
  expect(request?.method).toBe("POST");
  expect(Object.fromEntries((request?.body as FormData).entries())).toEqual({
    sample_id: "adversarial_search_demo",
    syllabus_text: "Alpha-Beta pruning",
    available_minutes: "45",
    study_mode: "ct_prep",
    retrieval_strategy: "bm25",
  });

  await updatePhaseProgress("plan-1", "phase-1", { completed: true });
  expect(fetchMock).toHaveBeenNthCalledWith(
    2,
    "/api/plans/plan-1/phases/phase-1",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true }),
    },
  );
  await expect(exportPlanText("plan-1", "ics")).resolves.toContain(
    "BEGIN:VCALENDAR",
  );
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/plans/plan-1/export?format=ics",
  );
});

it("preserves source links, the CT handoff, and detailed API errors", async () => {
  const selection = { courseId: "course 1", documentId: "document/2" };
  expect(ctDocumentUrl(selection)).toBe(
    "/ct?course=course+1&document=document%2F2",
  );
  expect(originalDocumentUrl(selection)).toBe(
    "/api/courses/course%201/documents/document%2F2/original",
  );
  vi.stubGlobal(
    "fetch",
    vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ detail: "Document is unavailable" }, { status: 409 }),
      ),
  );
  await expect(getPages(selection)).rejects.toThrow("Document is unavailable");
});

it("preserves historical mock and timed session requests", async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({ id: "test" }));
  vi.stubGlobal("fetch", fetchMock);
  await createMock("signals", {
    analysis_id: "analysis-1",
    mode: "historical_mock",
  });
  await startSession("signals", "exam-1");
  await updateSession("signals", "session-1", {
    action: "complete",
    elapsed_seconds: 60,
  });
  expect(
    fetchMock.mock.calls.map(([url, request]) => [
      url,
      request?.method,
      JSON.parse(String(request?.body)),
    ]),
  ).toEqual([
    [
      "/api/courses/signals/simulations/mocks",
      "POST",
      { analysis_id: "analysis-1", mode: "historical_mock" },
    ],
    [
      "/api/courses/signals/simulations/sessions",
      "POST",
      { exam_id: "exam-1" },
    ],
    [
      "/api/courses/signals/simulations/sessions/session-1",
      "PATCH",
      { action: "complete", elapsed_seconds: 60 },
    ],
  ]);
});
