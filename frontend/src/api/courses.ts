import { parseError } from "./client";
import type { StudyPlanResponse } from "./types";

export type DocumentRole =
  "syllabus" | "lecture" | "supporting_material" | "past_paper";
export type DocumentStatus =
  "queued" | "processing" | "ready" | "needs_ocr" | "failed";

export interface Course {
  id: string;
  name: string;
}

export interface CourseDocument {
  id: string;
  course_id: string;
  filename: string;
  role: DocumentRole;
  format: "pdf" | "markdown" | "txt";
  status: DocumentStatus;
  page_count: number | null;
  text_page_count: number | null;
  error: string | null;
}

export interface DocumentPage {
  number: number;
  text: string;
  first_line: number | null;
  last_line: number | null;
}

export interface LibrarySelection {
  courseId: string;
  documentId: string;
}

async function fetchJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(await parseError(response));
  return response.json() as Promise<T>;
}

const coursesPath = "/api/courses";

function documentsPath(courseId: string): string {
  return coursesPath + "/" + encodeURIComponent(courseId) + "/documents";
}

function documentPath({ courseId, documentId }: LibrarySelection): string {
  return documentsPath(courseId) + "/" + encodeURIComponent(documentId);
}

export function listCourses(): Promise<Course[]> {
  return fetchJson(coursesPath);
}

export function createCourse(name: string): Promise<Course> {
  return fetchJson(coursesPath, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function listDocuments(
  courseId: string,
  signal?: AbortSignal,
): Promise<CourseDocument[]> {
  return fetchJson(documentsPath(courseId), signal ? { signal } : undefined);
}

export function uploadDocument(
  courseId: string,
  file: File,
  role: DocumentRole,
): Promise<CourseDocument> {
  const body = new FormData();
  body.append("file", file);
  body.append("role", role);
  return fetchJson(documentsPath(courseId), { method: "POST", body });
}

export function getDocument(
  selection: LibrarySelection,
  signal?: AbortSignal,
): Promise<CourseDocument> {
  return fetchJson(documentPath(selection), signal ? { signal } : undefined);
}

export function getPages(
  selection: LibrarySelection,
  signal?: AbortSignal,
): Promise<DocumentPage[]> {
  return fetchJson(
    documentPath(selection) + "/pages",
    signal ? { signal } : undefined,
  );
}

export function originalDocumentUrl(selection: LibrarySelection): string {
  return documentPath(selection) + "/original";
}

export async function getOriginalText(
  selection: LibrarySelection,
  signal: AbortSignal,
): Promise<string> {
  const response = await fetch(originalDocumentUrl(selection), { signal });
  if (!response.ok) throw new Error(await parseError(response));
  return response.text();
}

export function ctDocumentUrl({
  courseId,
  documentId,
}: LibrarySelection): string {
  return (
    "/ct?" +
    new URLSearchParams({ course: courseId, document: documentId }).toString()
  );
}

export function generateCoursePlan(
  selection: LibrarySelection,
  payload: {
    syllabus_text: string;
    available_minutes: number;
    study_mode: string;
    retrieval_strategy: string;
  },
): Promise<StudyPlanResponse> {
  return fetchJson(documentPath(selection) + "/ct-plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
