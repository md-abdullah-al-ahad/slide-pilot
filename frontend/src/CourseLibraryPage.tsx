import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ExamAnalysisPanel } from "./components/ExamAnalysisPanel";
import "./exams.css";
import {
  createCourse,
  ctDocumentUrl,
  getPages,
  listCourses,
  listDocuments,
  originalDocumentUrl,
  uploadDocument,
} from "./api/courses";
import type { Course, CourseDocument, DocumentPage, DocumentRole, DocumentStatus } from "./api/courses";

const roleLabels: Record<DocumentRole, string> = {
  syllabus: "Syllabus",
  lecture: "Lecture",
  supporting_material: "Supporting material",
  past_paper: "Past examination paper",
};

const statusLabels: Record<DocumentStatus, string> = {
  queued: "Queued for extraction",
  processing: "Extracting text",
  ready: "Ready",
  needs_ocr: "Image only · OCR during analysis",
  failed: "Extraction failed",
};

const pendingStatuses: ReadonlySet<DocumentStatus> = new Set(["queued", "processing"]);

export function CourseLibraryPage({ initialCourseId }: { initialCourseId: string | null }) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [courseId, setCourseId] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listCourses().then((items) => {
      if (!active) return;
      setCourses(items);
      const saved = items.find((course) => course.id === initialCourseId);
      setCourseId(saved?.id ?? items[0]?.id ?? "");
    }).catch((err: Error) => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [initialCourseId]);

  function chooseCourse(id: string) {
    setCourseId(id);
    window.history.replaceState(null, "", "/final?course=" + encodeURIComponent(id));
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || saving) return;
    setSaving(true);
    setError(null);
    try {
      const course = await createCourse(trimmedName);
      setCourses((previous) => [...(previous ?? []), course]);
      setName("");
      chooseCourse(course.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The course could not be created.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="container course-page" id="course-library">
      <header className="course-header">
        <h1>Final Exam Preparation</h1>
        <p>Map course materials to your syllabus and compare evidence from past examinations.</p>
      </header>

      <section className="card course-panel" aria-labelledby="course-heading">
        <h2 id="course-heading">Courses</h2>
        {error && <p className="error-banner" role="alert">{error}</p>}
        {courses === null && !error && <p role="status">Loading courses…</p>}
        {courses !== null && (
          <div className="course-controls">
            {courses.length > 0 && (
              <label className="field">
                Course
                <select value={courseId} onChange={(event) => chooseCourse(event.target.value)}>
                  {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                </select>
              </label>
            )}
            <form className="course-controls" onSubmit={(event) => void handleCreate(event)}>
              <label className="field">
                New course name
                <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} />
              </label>
              <button className="btn btn-primary" disabled={saving || !name.trim()}>
                {saving ? "Creating…" : "Create course"}
              </button>
            </form>
          </div>
        )}
      </section>

      {courseId && <CourseDocuments key={courseId} courseId={courseId} />}
    </main>
  );
}

function CourseDocuments({ courseId }: { courseId: string }) {
  const [documents, setDocuments] = useState<CourseDocument[] | null>(null);
  const [role, setRole] = useState<DocumentRole>("lecture");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [inspected, setInspected] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let poll: number | undefined;
    async function load() {
      try {
        const items = await listDocuments(courseId);
        if (!active) return;
        setDocuments(items);
        setLoadError(null);
        if (items.some((document) => pendingStatuses.has(document.status))) {
          poll = window.setTimeout(() => void load(), 1500);
        }
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : "Documents could not be loaded.");
      }
    }
    void load();
    return () => {
      active = false;
      window.clearTimeout(poll);
    };
  }, [courseId, refresh]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || uploading) return;
    const form = event.currentTarget;
    setUploading(true);
    setUploadError(null);
    try {
      await uploadDocument(courseId, file, role);
      form.reset();
      setFile(null);
      setRefresh((value) => value + 1);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "The document could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
    <section className="card course-panel" aria-labelledby="documents-heading">
      <h2 id="documents-heading">Course documents</h2>
      <form className="course-controls" onSubmit={(event) => void handleUpload(event)}>
        <label className="field">
          Document role
          <select value={role} disabled={uploading} onChange={(event) => setRole(event.target.value as DocumentRole)}>
            {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="field">
          Document file
          <input
            type="file"
            accept=".pdf,.md,.markdown,.txt"
            disabled={uploading}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            required
          />
        </label>
        <button className="btn btn-primary" disabled={uploading || !file}>
          {uploading ? "Uploading…" : "Upload document"}
        </button>
      </form>
      {uploadError && <p role="alert" className="error-banner">{uploadError}</p>}
      {loadError && (
        <div role="alert" className="error-banner">
          <p>{loadError}</p>
          <button type="button" className="btn btn-secondary" onClick={() => setRefresh((value) => value + 1)}>
            Retry loading
          </button>
        </div>
      )}
      {documents === null && !loadError && <p role="status">Loading documents…</p>}
      {documents?.length === 0 && <p className="muted">Upload a PDF, Markdown or TXT document to get started.</p>}
      {!!documents?.length && (
        <ul className="course-documents">
          {documents.map((document) => {
            const selection = { courseId, documentId: document.id };
            const original = originalDocumentUrl(selection);
            const canInspect = document.page_count !== null;
            const canUseInCt = document.status === "ready" &&
              (document.role === "lecture" || document.role === "supporting_material");
            const isInspected = inspected === document.id;
            return (
              <li key={document.id} className="course-document">
                <div className="course-document-header">
                  <div>
                    <strong>{document.filename}</strong>
                    <p className="muted" role="status">
                      {roleLabels[document.role]} · {statusLabels[document.status]}
                      {document.format === "pdf" && document.page_count !== null &&
                        " · " + document.text_page_count + " of " + document.page_count + " pages have text"}
                    </p>
                    {document.error && <p className="course-document-error">{document.error}</p>}
                  </div>
                  <div className="course-document-actions">
                    <a className="btn btn-secondary" href={original} target="_blank" rel="noreferrer">Open original</a>
                    {canInspect && (
                      <button type="button" className="btn btn-secondary" aria-expanded={isInspected}
                        onClick={() => setInspected(isInspected ? null : document.id)}>
                        {isInspected ? "Hide pages" : "Inspect pages"}
                      </button>
                    )}
                    {canUseInCt && <a className="btn btn-secondary" href={ctDocumentUrl(selection)}>Use in CT</a>}
                  </div>
                </div>
                {isInspected && <SourcePages document={document} original={original} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
    <ExamAnalysisPanel courseId={courseId} documents={documents} />
    </>
  );
}

function SourcePages({ document, original }: { document: CourseDocument; original: string }) {
  const { id: documentId, course_id: courseId, format } = document;
  const [pages, setPages] = useState<DocumentPage[] | null>(null);
  const [number, setNumber] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getPages({ courseId, documentId }).then((items) => {
      if (active) setPages(items);
    }).catch((err: Error) => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [courseId, documentId]);

  if (error) return <p className="error-banner" role="alert">{error}</p>;
  if (pages === null) return <p role="status">Loading extracted text…</p>;
  const page = pages.find((item) => item.number === number);
  if (!page) return <p className="muted">Extracted page text is unavailable.</p>;
  return (
    <div className="source-pages">
      {format === "pdf" ? (
        <div className="course-controls">
          <label className="field">
            PDF page
            <select value={number} onChange={(event) => setNumber(Number(event.target.value))}>
              {pages.map((item) => <option key={item.number} value={item.number}>{item.number}</option>)}
            </select>
          </label>
          <a href={original + "#page=" + number} target="_blank" rel="noreferrer">Open this page in the original</a>
        </div>
      ) : (
        <p className="muted">Lines {page.first_line}–{page.last_line}</p>
      )}
      {page.text ? <pre tabIndex={0}>{page.text}</pre> : <p className="muted">This page has no extractable text.</p>}
    </div>
  );
}
