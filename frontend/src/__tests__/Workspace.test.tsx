import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import App from "@/App";
import type { Course } from "@/api/courses";
import { AppProviders } from "@/providers/AppProviders";

function renderWorkspace(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders>
        <App />
      </AppProviders>
    </MemoryRouter>,
  );
}

function mockCourses(initial: Course[]) {
  let courses = initial;
  const mock = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (url === "/api/courses" && init?.method === "POST") {
      const course = {
        id: "new-course",
        name: JSON.parse(String(init.body)).name,
      };
      courses = [...courses, course];
      return Response.json(course, { status: 201 });
    }
    if (url === "/api/courses") return Response.json(courses);
    if (String(url).endsWith("/documents/doc-1"))
      return Response.json({
        id: "doc-1",
        course_id: "signals",
        filename: "Lecture.md",
        role: "lecture",
        format: "markdown",
        status: "ready",
        page_count: 1,
        text_page_count: 1,
        error: null,
      });
    if (/\/(documents|analyses|roadmaps|sessions)$/.test(String(url)))
      return Response.json([]);
    throw new Error("Unexpected request: " + String(url));
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

it("filters real courses, selects a course in the sidebar, and navigates to its sections", async () => {
  mockCourses([
    { id: "signals", name: "Signals and Systems" },
    { id: "circuits", name: "Circuits" },
  ]);
  const user = userEvent.setup();
  renderWorkspace();

  const table = await screen.findByRole("table", { name: "Courses" });
  expect(
    within(table).getByRole("link", { name: "Circuits" }),
  ).toBeInTheDocument();
  await user.type(
    screen.getByRole("searchbox", { name: "Search courses" }),
    "signals",
  );
  expect(
    within(table).queryByRole("link", { name: "Circuits" }),
  ).not.toBeInTheDocument();
  expect(
    within(table).getByRole("link", { name: "Signals and Systems" }),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Select course" }));
  await user.click(await screen.findByRole("menuitem", { name: "Circuits" }));
  expect(
    await screen.findByRole("heading", { name: "Circuits" }),
  ).toBeInTheDocument();
  const navigation = screen.getByRole("navigation", {
    name: "Workspace navigation",
  });
  await user.click(
    within(navigation).getByRole("link", { name: "Question Bank" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Question Bank" }),
  ).toBeInTheDocument();
  expect(
    within(navigation).getByRole("link", { name: "Question Bank" }),
  ).toHaveAttribute("aria-current", "page");
});

it("validates a course name, creates the course through the API, and opens it", async () => {
  const requests = mockCourses([]);
  const user = userEvent.setup();
  renderWorkspace();

  expect(await screen.findByText("No courses yet")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "New course" }));
  const dialog = screen.getByRole("dialog", { name: "New course" });
  await user.click(
    within(dialog).getByRole("button", { name: "Create course" }),
  );
  expect(
    await within(dialog).findByText("Enter a course name."),
  ).toBeInTheDocument();
  await user.type(
    within(dialog).getByRole("textbox", { name: "Course name" }),
    "  Signals  ",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Create course" }),
  );

  expect(
    await screen.findByRole("heading", { name: "Signals" }),
  ).toBeInTheDocument();
  expect(requests).toHaveBeenCalledWith(
    "/api/courses",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ name: "Signals" }),
    }),
  );
});

it("persists the selected theme and desktop sidebar preferences", async () => {
  mockCourses([]);
  const user = userEvent.setup();
  renderWorkspace();
  await screen.findByText("No courses yet");

  await user.click(screen.getByRole("button", { name: "Change theme" }));
  await user.click(await screen.findByRole("menuitemradio", { name: "Dark" }));
  expect(document.documentElement).toHaveClass("dark");
  expect(window.localStorage.getItem("slidepilot.theme")).toBe("dark");

  const toggle = screen.getByRole("button", { name: "Toggle sidebar" });
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(window.localStorage.getItem("slidepilot.sidebar")).toBe("closed");
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
});

it("retains the course context on the legacy CT document link", async () => {
  mockCourses([{ id: "signals", name: "Signals and Systems" }]);
  renderWorkspace("/?course=signals&document=doc-1");
  expect(
    await screen.findByRole("heading", { name: "CT Preparation" }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("link", { name: "Back to course documents" }),
  ).toHaveAttribute("href", "/courses/signals/documents?document=doc-1");
});
