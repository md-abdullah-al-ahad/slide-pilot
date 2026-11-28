import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Course, CourseDocument } from "../api/courses";
import { correctAnalysis, getAnalysis, getRun, listRuns, requestAnalysis } from "../api/exams";
import type { AnalysisResult, Corrections, Run, Source } from "../api/exams";
import type { FinalSection } from "../CourseLibraryPage";
import { ExamPatterns } from "./ExamPatterns";
import { ExamQuestionBank, QuestionCorrection } from "./ExamQuestionBank";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";
import { ExamSyllabus } from "./ExamSyllabus";
import { PreparationWorkspace } from "./PreparationWorkspace";
import { SimulationWorkspace } from "./SimulationWorkspace";
import { StitchCourseOverview } from "./StitchCourseOverview";

export type ExamView = "intelligence" | "bank" | "roadmap" | "simulation";
type IntelligenceTab = "syllabus" | "patterns" | "review";

export interface ExamSidebarMeta {
  hasResult: boolean;
  courseCode: string | null;
  topicsCount: number;
  questionsCount: number;
  noticesCount: number;
  runStatus: Run["status"] | null;
}

export function ExamAnalysisPanel({
  course,
  courseId,
  documents,
  section,
  onSectionChange,
  onSidebarMeta,
  onFocusModeChange,
}: {
  course: Course;
  courseId: string;
  documents: CourseDocument[] | null;
  section: FinalSection;
  onSectionChange: (next: FinalSection) => void;
  onSidebarMeta: (meta: ExamSidebarMeta) => void;
  onFocusModeChange?: (focused: boolean) => void;
}) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [syllabus, setSyllabus] = useState("");
  const [intelTab, setIntelTab] = useState<IntelligenceTab>("syllabus");
  const [family, setFamily] = useState("");
  const [data, setData] = useState<{ runId: string; result: AnalysisResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparation, setPreparation] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const context: SourceContext = { courseId, documents: new Map(documents?.map((doc) => [doc.id, doc])) };
  const syllabuses = documents?.filter((doc) => doc.role === "syllabus") ?? [];
  const selectedSyllabus = syllabus || (syllabuses.length === 1 ? syllabuses[0].id : "");
  const runId = run?.id;
  const result = data?.runId === runId ? data?.result : null;

  useEffect(() => {
    const code = result?.papers.find((p) => p.course_code)?.course_code ?? null;
    onSidebarMeta({
      hasResult: Boolean(result && runId),
      courseCode: code,
      topicsCount: result?.topics.length ?? 0,
      questionsCount: result?.questions.length ?? 0,
      noticesCount: result?.notices.length ?? 0,
      runStatus: run?.status ?? null,
    });
  }, [result, runId, run?.status, onSidebarMeta]);

  useEffect(() => {
    let active = true;
    listRuns(courseId)
      .then((entries) => {
        if (!active) return;
        setRuns(entries);
        setRun(entries[0] ?? null);
        setSyllabus(entries[0]?.syllabus_document_id ?? "");
      })
      .catch((failure: Error) => {
        if (active) setError(failure.message);
      })
      .finally(() => {
        if (active) setLoadingRuns(false);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  useEffect(() => {
    if (!runId) return;
    let active = true;
    let timeout: number | undefined;
    const id = runId;
    async function refresh() {
      try {
        const current = await getRun(courseId, id);
        if (!active) return;
        setRun(current);
        setRuns((previous) => previous.map((item) => (item.id === current.id ? current : item)));
        if (current.status === "queued" || current.status === "processing") {
          timeout = window.setTimeout(() => void refresh(), 1200);
        } else if (current.status === "ready") {
          const loaded = await getAnalysis(courseId, id);
          if (active) {
            setData({ runId: id, result: loaded });
            setPreparation(loaded.preparation);
          }
        }
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "Analysis could not be loaded.");
      }
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [courseId, runId]);

  function updateRun(next: Run) {
    setRun(next);
    setRuns((previous) => [next, ...previous.filter((item) => item.id !== next.id)]);
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSyllabus) return;
    setBusy(true);
    setError(null);
    setFamily("");
    try {
      const prep = selectedSyllabus === result?.syllabus_document_id ? preparation : {};
      updateRun(await requestAnalysis(courseId, selectedSyllabus, prep));
      setIntelTab("syllabus");
      onSectionChange("intelligence");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Analysis could not be queued.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCorrections(input: Corrections) {
    if (!runId) return;
    setBusy(true);
    setError(null);
    try {
      updateRun(await correctAnalysis(courseId, runId, input));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The correction could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const showRunToolbar =
    section === "documents" ||
    (section === "intelligence" && (!result || run?.status !== "ready"));

  return (
    <section
      className={section === "documents" ? "exam-panel exam-panel-docs-bar" : "exam-panel"}
      aria-labelledby={showRunToolbar ? "exam-analysis-heading" : undefined}
    >
      {showRunToolbar && (
        <div className="exam-run-toolbar">
          <div>
            <h2 id="exam-analysis-heading" className="text-sm font-semibold text-on-surface">
              Examination analysis
            </h2>
            {documents === null && <p className="muted">Loading course documents…</p>}
            {documents !== null && syllabuses.length === 0 && (
              <p className="muted">Upload a document with the Syllabus role to begin examination analysis.</p>
            )}
          </div>
          <div className="exam-run-controls">
            {syllabuses.length > 0 && (
              <form className="exam-run-controls" onSubmit={(event) => void start(event)}>
                <label className="field">
                  Current syllabus
                  <select value={selectedSyllabus} onChange={(event) => setSyllabus(event.target.value)} required>
                    <option value="">Choose a syllabus</option>
                    {syllabuses.map((doc) => <option key={doc.id} value={doc.id}>{doc.filename}</option>)}
                  </select>
                </label>
                <button className="btn btn-primary" disabled={loadingRuns || busy || !selectedSyllabus}>
                  Analyze course
                </button>
              </form>
            )}
            {runs.length > 1 && (
              <label className="field exam-revision">
                Analysis revision
                <select
                  value={runId ?? ""}
                  onChange={(event) => {
                    const selected = runs.find((item) => item.id === event.target.value);
                    if (selected) {
                      setRun(selected);
                      setSyllabus(selected.syllabus_document_id);
                      setFamily("");
                      setError(null);
                    }
                  }}
                >
                  {runs.map((item) => (
                    <option key={item.id} value={item.id}>
                      {new Date(item.created_at).toLocaleString()} · {item.status}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      )}

      {error && <p className="error-banner" role="alert">{error}</p>}
      {run?.status === "queued" && (
        <p className="info-banner" role="status">Analysis queued. Document extraction runs first.</p>
      )}
      {run?.status === "processing" && (
        <p className="info-banner" role="status">Processing sources and reconciling examination evidence…</p>
      )}
      {run?.status === "failed" && (
        <p className="error-banner" role="alert">{run.error ?? "The worker could not complete this analysis."}</p>
      )}
      {section !== "documents" && section !== "overview" && run?.status === "ready" && !result && !error && (
        <p className="muted" role="status">Loading analysis…</p>
      )}

      {section === "overview" && (
        <StitchCourseOverview
          course={course}
          documents={documents}
          analysis={result ?? null}
          onNavigate={onSectionChange}
        />
      )}

      {section === "intelligence" && result && runId && (
        <div className="flex flex-col gap-5 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/60 pb-3">
            <div className="segmented-tabs" role="tablist" aria-label="Exam intelligence views">
              <button
                type="button"
                aria-pressed={intelTab === "syllabus"}
                onClick={() => setIntelTab("syllabus")}
              >
                Syllabus and priorities
              </button>
              <button
                type="button"
                aria-pressed={intelTab === "patterns"}
                onClick={() => setIntelTab("patterns")}
              >
                Exam patterns
              </button>
              <button
                type="button"
                aria-pressed={intelTab === "review"}
                onClick={() => setIntelTab("review")}
              >
                Review evidence{result.notices.length > 0 ? ` (${result.notices.length})` : ""}
              </button>
            </div>
            {runs.length > 1 && (
              <span className="text-xs text-on-surface-variant">
                Revision: {new Date(run!.created_at).toLocaleString()}
              </span>
            )}
          </div>

          {intelTab === "syllabus" && (
            <ExamSyllabus
              key={runId}
              analysis={result}
              context={context}
              preparation={preparation}
              busy={busy}
              onCorrect={(input) => void submitCorrections(input)}
              onPreparation={(id, value) =>
                setPreparation((previous) => {
                  const updated = { ...previous };
                  if (value === "") delete updated[id];
                  else updated[id] = Number(value);
                  return updated;
                })
              }
            />
          )}
          {intelTab === "patterns" && (
            <ExamPatterns
              analysis={result}
              context={context}
              onFamily={(id) => {
                setFamily(id);
                onSectionChange("bank");
              }}
            />
          )}
          {intelTab === "review" && (
            <EvidenceReview
              key={runId}
              analysis={result}
              context={context}
              busy={busy}
              onCorrect={(input) => void submitCorrections(input)}
            />
          )}
        </div>
      )}

      {section === "bank" && result && runId && (
        <>
          <div className="exam-bank-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setIntelTab("patterns");
                onSectionChange("intelligence");
              }}
            >
              Exam patterns
            </button>
          </div>
          <ExamQuestionBank
            key={runId + family}
            analysis={result}
            context={context}
            initialFamily={family}
            runId={runId}
            busy={busy}
            onCorrect={(input) => void submitCorrections(input)}
          />
        </>
      )}

      {section === "roadmap" && result && runId && (
        <PreparationWorkspace context={context} analysisId={runId} analysis={result} />
      )}

      {section === "simulation" && result && runId && (
        <SimulationWorkspace
          context={context}
          analysisId={runId}
          analysis={result}
          onFocusModeChange={onFocusModeChange}
        />
      )}
    </section>
  );
}

function EvidenceReview({ analysis, context, busy, onCorrect }: {
  analysis: AnalysisResult; context: SourceContext; busy: boolean; onCorrect: (input: Corrections) => void;
}) {
  const [target, setTarget] = useState<Source | null>(null);
  const questions = new Map(analysis.questions.map((item) => [item.id, item]));
  const pageCounts = new Map<string, { total: number; uncertain: number; visual: number; overlay: number }>();
  for (const page of analysis.page_evidence) {
    const current = pageCounts.get(page.document_id) ?? { total: 0, uncertain: 0, visual: 0, overlay: 0 };
    current.total++;
    if (page.uncertain) current.uncertain++;
    if (page.visual) current.visual++;
    if (page.method === "ocr" || page.method === "vision" || page.method === "corrected") current.overlay++;
    pageCounts.set(page.document_id, current);
  }
  function savePage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    const data = new FormData(event.currentTarget);
    const text = String(data.get("transcription")).trim();
    if (text) onCorrect({ pages: [{ document_id: target.document_id, page: target.page, text }] });
  }
  return (
    <section className="exam-section-stack" aria-labelledby="exam-review-heading">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h3 id="exam-review-heading">Review evidence</h3>
          <p className="muted">Resolve uncertain transcriptions, unmapped questions and missing mark reconciliations.</p>
        </div>
        <span className={analysis.notices.length ? "badge badge-warn" : "badge badge-success"}>
          {analysis.notices.length} notice{analysis.notices.length === 1 ? "" : "s"}
        </span>
      </div>

      {!analysis.notices.length && <p className="muted">There are no flagged issues in this analysis.</p>}

      {target && (
        <form className="exam-edit-page" onSubmit={savePage} key={target.document_id + target.page}>
          <h4>Correct page {target.page} · {context.documents.get(target.document_id)?.filename}</h4>
          <ExamSources refs={[target]} context={context} />
          <label className="field">
            Transcription of the entire page
            <textarea name="transcription" rows={8} required maxLength={150000} />
          </label>
          <div className="toolbar-row">
            <button className="btn btn-primary" disabled={busy}>Save page correction</button>
            <button type="button" className="btn btn-secondary" onClick={() => setTarget(null)}>Cancel</button>
          </div>
        </form>
      )}

      {analysis.notices.length > 0 && (
        <ul className="exam-list">
          {analysis.notices.map((notice, index) => {
            const question = notice.target ? questions.get(notice.target) : undefined;
            const page = notice.sources.find((ref) =>
              analysis.page_evidence.some((item) => item.document_id === ref.document_id && item.page === ref.page),
            );
            return (
              <li key={notice.code + index}>
                <p>{notice.message}</p>
                <ExamSources refs={notice.sources} context={context} />
                {question && <QuestionCorrection question={question} topics={analysis.topics} busy={busy} onCorrect={onCorrect} />}
                {page && (
                  <div style={{ marginTop: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTarget(page)}>
                      Correct page transcription
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <details>
        <summary>Per document processing evidence</summary>
        <ul className="exam-list">
          {[...pageCounts].map(([id, count]) => (
            <li key={id}>
              <strong>{context.documents.get(id)?.filename ?? "Document"}</strong>
              <p className="muted">
                {count.total} pages · {count.overlay} OCR, visual or corrected transcriptions · {count.uncertain} uncertain · {count.visual} with visual resources
              </p>
              {analysis.page_evidence.filter((page) => page.document_id === id && page.uncertain).map((page) => (
                <button
                  key={page.page}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setTarget({ document_id: id, page: page.page, first_line: null, last_line: null, quote: "" })}
                >
                  Correct page {page.page}
                </button>
              ))}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
