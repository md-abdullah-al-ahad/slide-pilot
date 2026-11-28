import type {
  CourseDocument,
  DocumentRole,
  DocumentStatus,
} from "@/api/courses";

export const roles = {
  syllabus: "Syllabus",
  lecture: "Lecture",
  supporting_material: "Supporting material",
  past_paper: "Past examination paper",
} satisfies Record<DocumentRole, string>;

export const statuses = {
  queued: "Queued",
  processing: "Extracting text",
  ready: "Ready",
  needs_ocr: "Needs OCR",
  failed: "Extraction failed",
} satisfies Record<DocumentStatus, string>;

export const formats = {
  pdf: "PDF",
  markdown: "Markdown",
  txt: "Plain text",
} satisfies Record<CourseDocument["format"], string>;

export const roleOptions = Object.keys(roles) as DocumentRole[];
export const statusOptions = Object.keys(statuses) as DocumentStatus[];

export function isDocumentRole(value: string | null): value is DocumentRole {
  return roleOptions.some((role) => role === value);
}

export function isDocumentStatus(
  value: string | null,
): value is DocumentStatus {
  return statusOptions.some((status) => status === value);
}

export function isExtracting(status: DocumentStatus) {
  return status === "queued" || status === "processing";
}

export function canUseInCt(document: CourseDocument) {
  return (
    document.status === "ready" &&
    (document.role === "lecture" || document.role === "supporting_material")
  );
}

export function validateUpload(file: File) {
  if (!/\.(pdf|md|markdown|txt)$/i.test(file.name.trim()))
    return "Choose a PDF, Markdown, or TXT file.";
  if (!file.size) return "This file is empty.";
  if (file.size > 15 * 1024 * 1024) return "This file exceeds the 15 MB limit.";
}
