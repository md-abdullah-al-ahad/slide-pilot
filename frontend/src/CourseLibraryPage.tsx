import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowRight,
  BookOpenCheck,
  FileEdit,
  FileText,
  Layers,
  LayoutDashboard,
  Plus,
  ScrollText,
  Route,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "./components/AppShell";
import { ExamAnalysisPanel } from "./components/ExamAnalysisPanel";
import type { ExamSidebarMeta, ExamView } from "./components/ExamAnalysisPanel";
import "./courses.css";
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

export type FinalSection = "overview" | "documents" | ExamView;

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

const sectionMeta: Record<FinalSection, { title: string; subtitle: string }> = {
  overview: {
    title: "Overview",
    subtitle: "Preparation progress, today's study plan and topic priorities",
  },
  documents: {
    title: "Documents",
    subtitle: "Manage syllabi, lecture decks and past examination papers",
  },
  intelligence: {
    title: "Exam intelligence",
    subtitle: "Syllabus coverage, historical patterns and source verification",
  },
  bank: {
    title: "Question bank",
    subtitle: "Search historical questions, inspect sources and reconcile marks",
  },
  roadmap: {
    title: "Study roadmap",
    subtitle: "Daily schedule, master topic plan and progress replanning",
  },
  simulation: {
    title: "Exam simulation",
    subtitle: "Examination blueprint, mock generator and timed exam practice",
  },
};

function statusBadgeClass(status: DocumentStatus) {
  if (status === "ready") return "badge badge-success";
  if (status === "failed") return "badge badge-danger";
  return "badge badge-warn";
}

function roleBadgeClass(role: DocumentRole) {
  if (role === "syllabus") return "badge badge-info";
  if (role === "past_paper") return "badge badge-warn";
  return "badge";
}

export function CourseLibraryPage({ initialCourseId }: { initialCourseId: string | null }) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [courseId, setCourseId] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listCourses()
      .then((items) => {
        if (!active) return;
        setCourses(items);
        const saved = items.find((course) => course.id === initialCourseId);
        setCourseId(saved?.id ?? items[0]?.id ?? "");
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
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

  if (courseId && courses) {
    const activeCourse = courses.find((item) => item.id === courseId) ?? courses[0];
    return (
      <CourseWorkspace
        key={courseId}
        courses={courses}
        activeCourse={activeCourse}
        courseId={courseId}
        chooseCourse={chooseCourse}
        newName={name}
        setNewName={setName}
        savingCourse={saving}
        courseError={error}
        onCreateCourse={handleCreate}
      />
    );
  }

  return (
    <AppShell mode="final" pageSubtitle="Course setup" sidebarContent={null}>
      <div id="course-library">
        <header className="page-intro">
          <h1>Prepare for your final exam</h1>
          <p>Bring your course materials together to see what the syllabus covers, which questions recur, and what to study next.</p>
        </header>
        {error && <p className="error-banner mb-4" role="alert">{error}</p>}
        {courses === null && !error && (
          <p className="muted" role="status">Loading courses…</p>
        )}
        {courses !== null && courses.length === 0 && (
          <section className="course-setup" aria-labelledby="course-heading">
            <div className="course-setup-form">
              <h2 id="course-heading">Create your first course</h2>
              <form onSubmit={(event) => void handleCreate(event)}>
                <label className="field">
                  New course name
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="e.g. Digital Signal Processing"
                    required
                    maxLength={120}
                  />
                </label>
                <button className="btn btn-primary" disabled={saving || !name.trim()}>
                  {saving ? "Creating…" : "Create course"} <ArrowRight size={16} aria-hidden="true" />
                </button>
              </form>
            </div>
            <div className="course-setup-materials">
              <h3>What to add</h3>
              <ul>
                <li><ScrollText size={20} aria-hidden="true" /><div><strong>Current syllabus</strong><p>Defines the topics to prepare.</p></div></li>
                <li><Layers size={20} aria-hidden="true" /><div><strong>Lecture materials</strong><p>Show where to study each topic.</p></div></li>
                <li><FileText size={20} aria-hidden="true" /><div><strong>Past papers <span className="field-optional">Optional</span></strong><p>Reveal recurring questions and exam patterns.</p></div></li>
              </ul>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}

function CourseWorkspace({
  courses,
  activeCourse,
  courseId,
  chooseCourse,
  newName,
  setNewName,
  savingCourse,
  courseError,
  onCreateCourse,
}: {
  courses: Course[];
  activeCourse: Course;
  courseId: string;
  chooseCourse: (id: string) => void;
  newName: string;
  setNewName: (value: string) => void;
  savingCourse: boolean;
  courseError: string | null;
  onCreateCourse: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const [section, setSection] = useState<FinalSection>("documents");
  const [userNavigated, setUserNavigated] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [documents, setDocuments] = useState<CourseDocument[] | null>(null);
  const [role, setRole] = useState<DocumentRole>("lecture");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [inspected, setInspected] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [simFocus, setSimFocus] = useState(false);
  const [meta, setMeta] = useState<ExamSidebarMeta>({
    hasResult: false,
    courseCode: null,
    topicsCount: 0,
    questionsCount: 0,
    noticesCount: 0,
    runStatus: null,
  });

  const navigate = useCallback((next: FinalSection) => {
    setUserNavigated(true);
    setSection(next);
    window.scrollTo(0, 0);
    document.getElementById("workspace")?.focus({ preventScroll: true });
  }, []);

  const handleMeta = useCallback((next: ExamSidebarMeta) => {
    setMeta(next);
  }, []);

  // Open the overview when an existing analysis is ready.
  useEffect(() => {
    if (!userNavigated && meta.hasResult && section === "documents") {
      setSection("overview");
    }
  }, [meta.hasResult, userNavigated, section]);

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

  const info = sectionMeta[section];
  const analysisReady = meta.hasResult;

  const navItems: {
    id: FinalSection;
    label: string;
    icon: typeof LayoutDashboard;
    disabled: boolean;
    badge?: number;
  }[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard, disabled: false },
    { id: "documents", label: "Documents", icon: FileText, disabled: false, badge: documents?.length },
    {
      id: "intelligence",
      label: "Exam intelligence",
      icon: TrendingUp,
      disabled: !analysisReady && meta.runStatus === null,
    },
    {
      id: "bank",
      label: "Question bank",
      icon: BookOpenCheck,
      disabled: !analysisReady,
      badge: meta.questionsCount || undefined,
    },
    { id: "roadmap", label: "Study roadmap", icon: Route, disabled: !analysisReady },
    { id: "simulation", label: "Exam simulation", icon: FileEdit, disabled: !analysisReady },
  ];

  const sidebarContent = (
    <>
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = section === item.id;
        return (
          <div key={item.id} className="app-subnav-item">
            <button
              type="button"
              disabled={item.disabled}
              aria-current={active ? "page" : undefined}
              onClick={() => navigate(item.id)}
              className="app-subnav-link"
            >
              <Icon size={17} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
            {item.badge !== undefined && <small>{item.badge}</small>}
          </div>
        );
      })}
    </>
  );

  const headerActions = (
    <select
      aria-label="Course"
      value={courseId}
      onChange={(event) => chooseCourse(event.target.value)}
      className="h-8 text-xs bg-surface-container-lowest border border-outline-variant rounded-lg px-2.5 text-on-surface"
    >
      {courses.map((course) => (
        <option key={course.id} value={course.id}>
          {course.name}
        </option>
      ))}
    </select>
  );

  return (
    <AppShell
      mode="final"
      courseId={courseId}
      courseTitle={activeCourse.name}
      courseCode={meta.courseCode}
      onCourseSwitcherClick={() => setSwitcherOpen((prev) => !prev)}
      hideSidebar={section === "simulation" && simFocus}
      pageSubtitle={info.title}
      sidebarContent={sidebarContent}
      headerActions={headerActions}
    >
      <div id="course-library">
        {section !== "overview" && !(section === "simulation" && simFocus) && (
          <header className="page-intro page-intro-compact">
            <h1>{info.title}</h1>
            <p>{info.subtitle}</p>
          </header>
        )}
        {switcherOpen && (
          <div className="mb-4 p-4 rounded-xl bg-surface-container-lowest border border-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                Switch course:
              </span>
              {courses.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    chooseCourse(c.id);
                    setSwitcherOpen(false);
                  }}
                  className={[
                    "px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors",
                    c.id === courseId
                      ? "bg-primary-fixed text-on-primary-fixed-variant border-primary/30"
                      : "bg-surface text-on-surface-variant border-outline-variant hover:bg-surface-container-low",
                  ].join(" ")}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                navigate("documents");
                setSwitcherOpen(false);
              }}
              className="btn btn-secondary btn-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              New course
            </button>
          </div>
        )}

        {courseError && <p className="error-banner mb-4" role="alert">{courseError}</p>}

        {section === "documents" && (
          <>
            <section
              aria-labelledby="course-heading"
              className="course-manage-strip"
            >
              <div>
                <h2 id="course-heading" className="text-lg font-semibold text-on-surface">
                  {activeCourse.name}
                </h2>
                <p className="muted">Switch courses or create another course workspace.</p>
              </div>
              <form className="course-inline-form" onSubmit={(event) => void onCreateCourse(event)}>
                <label className="field">
                  New course name
                  <input
                    value={newName}
                    onChange={(event) => setNewName(event.target.value)}
                    placeholder="New course name…"
                    required
                    maxLength={120}
                  />
                </label>
                <button className="btn btn-primary" disabled={savingCourse || !newName.trim()}>
                  {savingCourse ? "Creating…" : "Create course"}
                </button>
              </form>
            </section>

            <section aria-labelledby="documents-heading">
              <div className="section-header">
                <div>
                  <h2 id="documents-heading">Course documents</h2>
                  <p className="muted">Upload PDF, Markdown or plain text. Set a role for each document before uploading.</p>
                </div>
                {documents && (
                  <span className="badge tabular">{documents.length} source{documents.length === 1 ? "" : "s"}</span>
                )}
              </div>

              <form className="upload-strip" onSubmit={(event) => void handleUpload(event)}>
                <label className="field">
                  Document role
                  <select value={role} disabled={uploading} onChange={(event) => setRole(event.target.value as DocumentRole)}>
                    {Object.entries(roleLabels).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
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
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRefresh((value) => value + 1)}>
                    Retry loading
                  </button>
                </div>
              )}
              {documents === null && !loadError && <p className="muted" role="status">Loading documents…</p>}
              {documents?.length === 0 && (
                <p className="muted">Upload a Syllabus, Lecture or Past examination paper PDF/Markdown/TXT to begin.</p>
              )}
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
                          <div className="course-document-meta">
                            <div className="course-document-title">
                              <FileText size={18} aria-hidden="true" />
                              <strong>{document.filename}</strong>
                              <span className={roleBadgeClass(document.role)}>{roleLabels[document.role]}</span>
                              <span className={statusBadgeClass(document.status)}>{statusLabels[document.status]}</span>
                            </div>
                            <p className="muted" role="status">
                              {roleLabels[document.role]} · {statusLabels[document.status]}
                              {document.format === "pdf" && document.page_count !== null &&
                                " · " + document.text_page_count + " of " + document.page_count + " pages have text"}
                            </p>
                            {document.error && <p className="course-document-error">{document.error}</p>}
                          </div>
                          <div className="course-document-actions">
                            <a className="btn btn-secondary btn-sm" href={original} target="_blank" rel="noreferrer">
                              Open original
                            </a>
                            {canInspect && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                aria-expanded={isInspected}
                                onClick={() => setInspected(isInspected ? null : document.id)}
                              >
                                {isInspected ? "Hide pages" : "Inspect pages"}
                              </button>
                            )}
                            {canUseInCt && (
                              <a className="btn btn-ghost btn-sm" href={ctDocumentUrl(selection)}>Use in CT</a>
                            )}
                          </div>
                        </div>
                        {isInspected && <SourcePages document={document} original={original} />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        <ExamAnalysisPanel
          course={activeCourse}
          courseId={courseId}
          documents={documents}
          section={section}
          onSectionChange={navigate}
          onSidebarMeta={handleMeta}
          onFocusModeChange={setSimFocus}
        />
      </div>
    </AppShell>
  );
}

function SourcePages({ document, original }: { document: CourseDocument; original: string }) {
  const { id: documentId, course_id: courseId, format } = document;
  const [pages, setPages] = useState<DocumentPage[] | null>(null);
  const [number, setNumber] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getPages({ courseId, documentId })
      .then((items) => {
        if (active) setPages(items);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [courseId, documentId]);

  if (error) return <p className="error-banner" role="alert">{error}</p>;
  if (pages === null) return <p className="muted" role="status">Loading extracted text…</p>;
  const page = pages.find((item) => item.number === number);
  if (!page) return <p className="muted">Extracted page text is unavailable.</p>;
  return (
    <div className="source-pages">
      {format === "pdf" ? (
        <div className="toolbar-row">
          <label className="field">
            PDF page
            <select value={number} onChange={(event) => setNumber(Number(event.target.value))}>
              {pages.map((item) => <option key={item.number} value={item.number}>{item.number}</option>)}
            </select>
          </label>
          <a className="btn btn-ghost btn-sm" href={original + "#page=" + number} target="_blank" rel="noreferrer">
            Open this page in the original
          </a>
        </div>
      ) : (
        <p className="muted">Lines {page.first_line}–{page.last_line}</p>
      )}
      {page.text ? <pre tabIndex={0}>{page.text}</pre> : <p className="muted">This page has no extractable text.</p>}
    </div>
  );
}
