import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { CourseDocument } from "../api/courses";
import { correctAnalysis, getAnalysis, getRun, listRuns, requestAnalysis } from "../api/exams";
import type { AnalysisResult, Corrections, Run, Source } from "../api/exams";
import { ExamPatterns } from "./ExamPatterns";
import { ExamQuestionBank, QuestionCorrection } from "./ExamQuestionBank";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";
import { ExamSyllabus } from "./ExamSyllabus";
import { PreparationWorkspace } from "./PreparationWorkspace";
import { SimulationWorkspace } from "./SimulationWorkspace";

const views = [
  ["syllabus", "Syllabus and priorities"],
  ["patterns", "Exam patterns"],
  ["bank", "Question bank"],
  ["review", "Review evidence"],
  ["roadmap", "Study roadmap"],
  ["simulation", "Exam simulation"],
] as const;
type View = typeof views[number][0];

export function ExamAnalysisPanel({ courseId, documents }: { courseId: string; documents: CourseDocument[] | null }) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [syllabus, setSyllabus] = useState("");
  const [view, setView] = useState<View>("syllabus");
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
    let active = true;
    listRuns(courseId).then((entries) => {
      if (!active) return;
      setRuns(entries);
      setRun(entries[0] ?? null);
      setSyllabus(entries[0]?.syllabus_document_id ?? "");
    }).catch((failure: Error) => {
      if (active) setError(failure.message);
    }).finally(() => {
      if (active) setLoadingRuns(false);
    });
    return () => { active = false; };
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
        setRuns((previous) => previous.map((item) => item.id === current.id ? current : item));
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
      setView("syllabus");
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

  return (
    <section className="card course-panel exam-panel" aria-labelledby="exam-analysis-heading">
      <h2 id="exam-analysis-heading">Examination analysis</h2>
      {documents === null && <p className="muted">Loading the documents for this course.</p>}
      {documents !== null && syllabuses.length === 0 && <p className="muted">Upload a document with the Syllabus role to begin.</p>}
      {syllabuses.length > 0 && <form className="course-controls" onSubmit={(event) => void start(event)}>
        <label className="field">Current syllabus
          <select value={selectedSyllabus} onChange={(event) => setSyllabus(event.target.value)} required>
            <option value="">Choose a syllabus</option>
            {syllabuses.map((doc) => <option key={doc.id} value={doc.id}>{doc.filename}</option>)}
          </select>
        </label>
        <button className="btn btn-primary" disabled={loadingRuns || busy || !selectedSyllabus}>Analyze course</button>
      </form>}
      {runs.length > 1 && <label className="field exam-revision">Analysis revision
        <select value={runId ?? ""} onChange={(event) => {
          const selected = runs.find((item) => item.id === event.target.value);
          if (selected) { setRun(selected); setSyllabus(selected.syllabus_document_id); setFamily(""); setError(null); }
        }}>
          {runs.map((item) => <option key={item.id} value={item.id}>{new Date(item.created_at).toLocaleString()} · {item.status}</option>)}
        </select>
      </label>}
      {error && <p className="error-banner" role="alert">{error}</p>}
      {run?.status === "queued" && <p role="status">Analysis queued. Document extraction runs first.</p>}
      {run?.status === "processing" && <p role="status">Processing sources and reconciling examination evidence…</p>}
      {run?.status === "failed" && <p className="error-banner" role="alert">{run.error ?? "The worker could not complete this analysis."}</p>}
      {run?.status === "ready" && !result && !error && <p role="status">Loading analysis…</p>}
      {result && runId && (
        <>
          <nav className="exam-nav" aria-label="Examination analysis views">
            {views.map(([id, label]) => (
              <button key={id} className="btn btn-secondary" aria-pressed={view === id}
                onClick={() => { setView(id); if (id === "bank") setFamily(""); }}>
                {label}{id === "review" && result.notices.length > 0 ? " (" + result.notices.length + ")" : ""}
              </button>
            ))}
          </nav>
          {view === "syllabus" && <ExamSyllabus key={runId} analysis={result} context={context} preparation={preparation}
            busy={busy} onCorrect={(input) => void submitCorrections(input)} onPreparation={(id, value) => setPreparation((previous) => {
              const updated = { ...previous };
              if (value === "") delete updated[id]; else updated[id] = Number(value);
              return updated;
            })} />}
          {view === "patterns" && <ExamPatterns analysis={result} context={context}
            onFamily={(id) => { setFamily(id); setView("bank"); }} />}
          {view === "bank" && <ExamQuestionBank key={runId + family} analysis={result} context={context} initialFamily={family}
            runId={runId} busy={busy} onCorrect={(input) => void submitCorrections(input)} />}
          {view === "review" && <EvidenceReview key={runId} analysis={result} context={context} busy={busy}
            onCorrect={(input) => void submitCorrections(input)} />}
          {view === "roadmap" && <PreparationWorkspace context={context} analysisId={runId} analysis={result} />}
          {view === "simulation" && <SimulationWorkspace context={context} analysisId={runId} analysis={result} />}
        </>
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
    <section aria-labelledby="exam-review-heading">
      <h3 id="exam-review-heading">Review evidence</h3>
      {!analysis.notices.length && <p className="muted">There are no flagged issues in this analysis.</p>}
      {target && <form className="exam-edit-page" onSubmit={savePage} key={target.document_id + target.page}>
        <h4>Correct page {target.page} · {context.documents.get(target.document_id)?.filename}</h4>
        <ExamSources refs={[target]} context={context} />
        <label className="field">Transcription of the entire page
          <textarea name="transcription" rows={8} required maxLength={150000} />
        </label>
        <div className="course-controls">
          <button className="btn btn-primary" disabled={busy}>Save page correction</button>
          <button type="button" className="btn btn-secondary" onClick={() => setTarget(null)}>Cancel</button>
        </div>
      </form>}
      <ul className="exam-list">
        {analysis.notices.map((notice, index) => {
          const question = notice.target ? questions.get(notice.target) : undefined;
          const page = notice.sources.find((ref) => analysis.page_evidence.some((item) => item.document_id === ref.document_id && item.page === ref.page));
          return <li key={notice.code + index}>
            <p>{notice.message}</p>
            <ExamSources refs={notice.sources} context={context} />
            {question && <QuestionCorrection question={question} topics={analysis.topics} busy={busy} onCorrect={onCorrect} />}
            {page && <button className="btn btn-secondary" onClick={() => setTarget(page)}>Correct page transcription</button>}
          </li>;
        })}
      </ul>
      <details>
        <summary>Per document processing evidence</summary>
        <ul className="exam-list">{[...pageCounts].map(([id, count]) => <li key={id}>
          <strong>{context.documents.get(id)?.filename ?? "Document"}</strong>
          <p>{count.total} pages · {count.overlay} OCR, visual or corrected transcriptions · {count.uncertain} uncertain · {count.visual} with visual resources</p>
          {analysis.page_evidence.filter((page) => page.document_id === id && page.uncertain).map((page) => (
            <button key={page.page} className="btn btn-secondary"
              onClick={() => setTarget({ document_id: id, page: page.page, first_line: null, last_line: null, quote: "" })}>
              Correct page {page.page}
            </button>
          ))}
        </li>)}</ul>
      </details>
    </section>
  );
}
