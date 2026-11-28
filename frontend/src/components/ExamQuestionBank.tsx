import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { getQuestionBank, questionKinds } from "../api/exams";
import type { AnalysisResult, Corrections, Question, Relevance } from "../api/exams";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";

const PAGE_SIZE = 20;

interface BankProps {
  context: SourceContext;
  runId: string;
  analysis: AnalysisResult;
  initialFamily: string;
  busy: boolean;
  onCorrect: (input: Corrections) => void;
}

export function ExamQuestionBank({ context, runId, analysis, initialFamily, busy, onCorrect }: BankProps) {
  const [filters, setFilters] = useState(() => new URLSearchParams(initialFamily ? { family_id: initialFamily } : {}));
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ total: number; items: Question[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(filters);
    params.set("offset", String(offset));
    params.set("limit", String(PAGE_SIZE));
    getQuestionBank(context.courseId, runId, params)
      .then((result) => {
        if (!active) return;
        setPage(result);
        setError(null);
      })
      .catch((failure: Error) => {
        if (active) setError(failure.message);
      });
    return () => { active = false; };
  }, [context.courseId, runId, filters, offset]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value.trim()) query.set(name, value.trim());
    }
    setOffset(0);
    setPage(null);
    setError(null);
    setFilters(query);
  }

  const years = [...new Set(analysis.papers.map((paper) => paper.year).filter((year) => year !== null))].sort((a, b) => b - a);
  const sessions = [...new Set(analysis.papers.map((paper) => paper.session).filter(Boolean))];
  const papers = new Map(analysis.papers.map((paper) => [paper.id, paper]));
  const topics = new Map(analysis.topics.map((topic) => [topic.id, topic]));
  const scores = new Map(analysis.topic_assessments.map((row) => [row.topic_id, row.preparation_priority]));
  const parentIds = new Set(analysis.questions.map((question) => question.parent_id).filter(Boolean));

  return (
    <section className="exam-section-stack" aria-labelledby="exam-bank-heading">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h3 id="exam-bank-heading">Question bank</h3>
          <p className="muted">Filter historical questions by topic, marks, family or syllabus alignment.</p>
        </div>
        {page && (
          <span className="badge tabular" role="status">
            {page.total} {page.total === 1 ? "question" : "questions"} found
          </span>
        )}
      </div>

      <form className="exam-filter-toolbar" onSubmit={applyFilters}>
        <div className="toolbar-row" style={{ width: "100%" }}>
          <label className="field" style={{ flex: "2 1 240px" }}>
            Search questions
            <input name="search" type="search" maxLength={200} placeholder="Keyword or expression…" />
          </label>
          <label className="field" style={{ flex: "1 1 170px" }}>
            Sort
            <select name="sort">
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="session">Session</option>
              <option value="topic">Topic</option>
              <option value="kind">Question type</option>
              <option value="marks">Marks</option>
              <option value="recurrence">Recurrence</option>
              <option value="family">Question family</option>
              <option value="relevance">Syllabus relevance</option>
              <option value="priority">Preparation priority</option>
            </select>
          </label>
          <button className="btn btn-primary">Apply filters</button>
        </div>

        <details open={Boolean(initialFamily) || undefined} style={{ width: "100%", margin: "4px 0 0" }}>
          <summary>More filters</summary>
          <div className="exam-filter-grid">
            <label className="field">Year
              <select name="year">
                <option value="">All years</option>
                {years.map((year) => <option key={year}>{year}</option>)}
              </select>
            </label>
            <label className="field">Session
              <select name="session">
                <option value="">All sessions</option>
                {sessions.map((session) => <option key={session}>{session}</option>)}
              </select>
            </label>
            <label className="field">Topic or subtopic
              <select name="topic_id">
                <option value="">All topics</option>
                {analysis.topics.map((topic) => <option value={topic.id} key={topic.id}>{topic.title}</option>)}
              </select>
            </label>
            <label className="field">Type
              <select name="kind">
                <option value="">All types</option>
                {Object.entries(questionKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="field">Minimum marks
              <input name="min_marks" type="number" min={0} max={10000} step={0.01} />
            </label>
            <label className="field">Maximum marks
              <input name="max_marks" type="number" min={0} max={10000} step={0.01} />
            </label>
            <label className="field">Recurrence
              <select name="recurring">
                <option value="">All questions</option>
                <option value="true">Recurring</option>
                <option value="false">No verified recurrence</option>
              </select>
            </label>
            <label className="field">Question family
              <select name="family_id" defaultValue={initialFamily}>
                <option value="">All families</option>
                {analysis.families.map((family) => <option key={family.id} value={family.id}>{family.title}</option>)}
              </select>
            </label>
            <label className="field">Syllabus relevance
              <select name="relevance">
                <option value="">All statuses</option>
                <option value="current">Current</option>
                <option value="outside">Outside current syllabus</option>
                <option value="uncertain">Uncertain</option>
              </select>
            </label>
            <label className="field">Minimum priority
              <input name="min_priority" type="number" min={0} max={100} step={0.01} />
            </label>
          </div>
          <div style={{ marginTop: 10 }}>
            <button className="btn btn-secondary btn-sm">Apply filters</button>
          </div>
        </details>
      </form>

      {error && <p className="error-banner" role="alert">{error}</p>}
      {page === null && !error && <p className="muted" role="status">Loading questions…</p>}
      {page && page.items.length === 0 && (
        <p className="muted">No questions match the selected filters.</p>
      )}

      {page && page.items.length > 0 && (
        <ol className="exam-list">
          {page.items.map((question) => {
            const paper = papers.get(question.paper_id);
            const parent = question.parent_id ? analysis.questions.find((item) => item.id === question.parent_id) : undefined;
            const priority = Math.max(0, ...question.topic_ids.map((id) => scores.get(id) ?? 0));
            const family = analysis.families.find((item) => item.id === question.family_id);
            const member = family?.members.find((item) => item.question_id === question.id);
            const topicText = question.topic_ids.map((id) => topics.get(id)?.title).filter(Boolean).join(", ") ||
              (question.relevance === "outside" ? "Outside current syllabus" : "Syllabus mapping uncertain");

            return (
              <li key={question.id}>
                <div className="exam-question-head">
                  <h4 style={{ fontSize: "var(--text-base)" }}>
                    Question {question.label} · {paper?.year ?? "Year unavailable"}{paper?.session ? " · " + paper.session : ""}
                  </h4>
                  <div className="exam-question-meta">
                    <span className="badge">{questionKinds[question.kind]}</span>
                    <span className="badge tabular">
                      {question.marks === null ? "Marks unavailable" : question.marks + " marks"}
                    </span>
                    {question.compulsory !== null && (
                      <span className={question.compulsory ? "badge badge-core" : "badge"}>
                        {question.compulsory ? "Compulsory" : "Optional"}
                      </span>
                    )}
                    {parentIds.has(question.id) && <span className="badge">Has subparts</span>}
                  </div>
                </div>

                {parent && parent.text !== parent.label && (
                  <p className="muted">Shared stem: {parent.text}</p>
                )}

                <p className="exam-question-text">{question.text}</p>

                <p className="secondary-text">
                  {topicText}
                  {priority > 0 && " · Priority " + priority}
                </p>

                {family && member && (
                  <p className="muted">
                    {family.appearances} sittings · {member.relation.replaceAll("_", " ")} ({member.method})
                  </p>
                )}

                <ExamSources refs={question.sources} context={context} />

                {question.visual_sources.length > 0 && (
                  <details>
                    <summary>Figures and tables in the original</summary>
                    <ExamSources refs={question.visual_sources} context={context} />
                  </details>
                )}

                <QuestionCorrection question={question} topics={analysis.topics} busy={busy} onCorrect={onCorrect} />
              </li>
            );
          })}
        </ol>
      )}

      {page && page.total > PAGE_SIZE && (
        <div className="toolbar-between">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous questions
          </button>
          <span className="muted tabular">
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, page.total)} of {page.total}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={offset + PAGE_SIZE >= page.total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next questions
          </button>
        </div>
      )}
    </section>
  );
}

export function QuestionCorrection({ question, topics, busy, onCorrect }: {
  question: Question; topics: AnalysisResult["topics"]; busy: boolean; onCorrect: (input: Corrections) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const marks = String(data.get("marks"));
    const topicIds = data.getAll("topic_ids").map(String);
    onCorrect({
      questions: {
        [question.id]: {
          marks: marks === "" ? null : Number(marks),
          topic_ids: topicIds,
          relevance: topicIds.length ? "current" : (data.get("relevance") as Relevance),
        },
      },
    });
  }

  return (
    <details>
      <summary>Correct marks or topic mapping</summary>
      <form className="exam-filter-grid" onSubmit={submit}>
        <label className="field">
          Marks
          <input name="marks" type="number" min={0} max={10000} step={0.01} defaultValue={question.marks ?? ""} />
        </label>
        <label className="field">
          Current syllabus topics
          <select name="topic_ids" multiple defaultValue={question.topic_ids} size={Math.max(2, Math.min(topics.length, 4))}>
            {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
          </select>
        </label>
        <label className="field">
          If no topics selected
          <select name="relevance" defaultValue={question.relevance === "outside" ? "outside" : "uncertain"}>
            <option value="uncertain">Uncertain</option>
            <option value="outside">Outside current syllabus</option>
          </select>
        </label>
        <button className="btn btn-primary btn-sm" disabled={busy}>Save question correction</button>
      </form>
    </details>
  );
}
