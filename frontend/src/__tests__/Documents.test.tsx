import { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import type { CourseDocument } from "@/api/courses";
import App from "@/App";
import { documentsQuery } from "@/features/documents/queries";
import { AppProviders } from "@/providers/AppProviders";

function document(
  id: string,
  data: Partial<CourseDocument> = {},
): CourseDocument {
  return {
    id,
    course_id: "signals",
    filename: id + ".txt",
    role: "lecture",
    format: "txt",
    status: "ready",
    page_count: 1,
    text_page_count: 1,
    error: null,
    ...data,
  };
}

function mount(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders>
        <App />
      </AppProviders>
    </MemoryRouter>,
  );
}

const courses = [
  { id: "signals", name: "Signals" },
  { id: "circuits", name: "Circuits" },
];

it("uploads valid files with their individual roles and shows a rejected file without losing successful uploads", async () => {
  const accepted: CourseDocument[] = [];
  const submissions: [string, string][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async (request, options) => {
      if (request === "/api/courses") return Response.json(courses);
      if (request !== "/api/courses/signals/documents")
        throw new Error(String(request));
      if (options?.method !== "POST") return Response.json(accepted);
      const data = options.body as FormData;
      const filename = (data.get("file") as File).name;
      submissions.push([filename, String(data.get("role"))]);
      if (filename === "broken.pdf")
        return Response.json(
          { detail: "The document does not have a valid PDF header." },
          { status: 422 },
        );
      const item = document("syllabus", {
        filename,
        role: "syllabus",
        status: "queued",
        page_count: null,
        text_page_count: null,
      });
      accepted.push(item);
      return Response.json(item, { status: 202 });
    }),
  );

  const user = userEvent.setup({ applyAccept: false });
  mount("/courses/signals/documents");
  expect(await screen.findByText("No documents yet")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Upload documents" }));
  const modal = screen.getByRole("dialog", { name: "Upload documents" });
  await user.upload(within(modal).getByLabelText("Drop files here"), [
    new File(["Sampling"], "outline.txt", { type: "text/plain" }),
    new File(["not a pdf"], "broken.pdf", { type: "application/pdf" }),
    new File(["invalid"], "notes.zip"),
  ]);
  expect(
    within(modal).getByText("Choose a PDF, Markdown, or TXT file."),
  ).toBeInTheDocument();
  await user.click(
    within(modal).getByRole("combobox", { name: "Role for outline.txt" }),
  );
  await user.click(await screen.findByRole("option", { name: "Syllabus" }));
  await user.click(
    within(modal).getByRole("button", { name: "Upload files (2)" }),
  );
  expect(
    await within(modal).findByText(
      "The document does not have a valid PDF header.",
    ),
  ).toBeInTheDocument();
  expect(within(modal).getByText("Queued")).toBeInTheDocument();
  expect(submissions).toEqual([
    ["outline.txt", "syllabus"],
    ["broken.pdf", "lecture"],
  ]);
  await user.click(within(modal).getByRole("button", { name: "Done" }));
  const table = await screen.findByRole("table", { name: "Course documents" });
  expect(
    within(table).getByRole("button", { name: "outline.txt" }),
  ).toBeInTheDocument();
  expect(within(table).queryByText("broken.pdf")).not.toBeInTheDocument();
});

it("filters course documents, inspects sources and preserves the selected CT material", async () => {
  const notes = document("notes");
  const paper = document("paper", {
    role: "past_paper",
    status: "needs_ocr",
    format: "pdf",
    filename: "paper.pdf",
    text_page_count: 0,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation(async (request) => {
      switch (request) {
        case "/api/courses":
          return Response.json(courses);
        case "/api/courses/signals/documents":
          return Response.json([notes, paper]);
        case "/api/courses/circuits/documents":
          return Response.json([
            document("circuits-sheet", { course_id: "circuits" }),
          ]);
        case "/api/courses/signals/documents/notes":
          return Response.json(notes);
        case "/api/courses/signals/documents/notes/pages":
          return Response.json([
            {
              number: 1,
              text: "Synthetic extracted notes",
              first_line: 1,
              last_line: 1,
            },
          ]);
        case "/api/courses/signals/documents/notes/original":
          return new Response("Synthetic original notes");
        case "/api/courses/circuits/analyses":
        case "/api/courses/circuits/roadmaps":
        case "/api/courses/circuits/simulations/sessions":
          return Response.json([]);
        default:
          throw new Error(String(request));
      }
    }),
  );
  const user = userEvent.setup();
  mount("/courses/signals/documents");
  const table = await screen.findByRole("table", { name: "Course documents" });
  await user.click(
    screen.getByRole("combobox", { name: "Filter by processing status" }),
  );
  await user.click(await screen.findByRole("option", { name: "Needs OCR" }));
  expect(within(table).getByText("paper.pdf")).toBeInTheDocument();
  expect(within(table).queryByText("notes.txt")).not.toBeInTheDocument();
  await user.click(
    screen.getByRole("combobox", { name: "Filter by processing status" }),
  );
  await user.click(await screen.findByRole("option", { name: "All statuses" }));
  await user.type(
    screen.getByRole("searchbox", { name: "Search documents" }),
    "notes",
  );
  expect(within(table).queryByText("paper.pdf")).not.toBeInTheDocument();

  await user.click(within(table).getByRole("button", { name: "notes.txt" }));
  const detail = screen.getByRole("complementary", {
    name: "Document details",
  });
  expect(
    await within(detail).findByText("Synthetic extracted notes"),
  ).toBeInTheDocument();
  await user.click(within(detail).getByRole("tab", { name: "Original" }));
  expect(
    await within(detail).findByText("Synthetic original notes"),
  ).toBeInTheDocument();
  await user.click(
    within(detail).getByRole("link", { name: "Use in CT Preparation" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Selected lecture material" }),
  ).toBeInTheDocument();
  expect(screen.getByText("notes.txt")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Select course" }));
  await user.click(await screen.findByRole("menuitem", { name: "Circuits" }));
  const nav = screen.getByRole("navigation", { name: "Workspace navigation" });
  await user.click(within(nav).getByRole("link", { name: "Documents" }));
  expect(await screen.findByText("circuits-sheet.txt")).toBeInTheDocument();
  expect(screen.queryByText("notes.txt")).not.toBeInTheDocument();
});

it("polls while extraction is active and stops for every terminal state", () => {
  const client = new QueryClient();
  const options = documentsQuery("signals");
  client.setQueryData(options.queryKey, [
    document("ready"),
    document("pending", { status: "queued" }),
  ]);
  const interval = options.refetchInterval;
  if (typeof interval !== "function")
    throw new Error("Expected status-dependent polling");
  const query = client
    .getQueryCache()
    .find({ queryKey: options.queryKey }) as unknown as Parameters<
    typeof interval
  >[0];
  expect(interval(query)).toBe(1500);
  client.setQueryData(options.queryKey, [
    document("processing", { status: "processing" }),
  ]);
  expect(interval(query)).toBe(1500);
  client.setQueryData(options.queryKey, [
    document("ready"),
    document("image", { status: "needs_ocr" }),
    document("failure", { status: "failed" }),
  ]);
  expect(interval(query)).toBe(false);
});
