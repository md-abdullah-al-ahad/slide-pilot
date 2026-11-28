import { questionKinds } from "../api/exams";
import type { AnalysisResult, Paper, QuestionKind } from "../api/exams";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";

function ruleLabel(rule: Paper["rule"]) {
  if (rule.mode === "unknown") return "Selection unresolved";
  if (rule.mode === "all") return "All questions";
  return "Choose " + rule.required + (rule.compulsory.length ? " · compulsory " + rule.compulsory.join(", ") : "");
}

export function ExamPatterns({ analysis, context, onFamily }: {
  analysis: AnalysisResult; context: SourceContext; onFamily: (id: string) => void;
}) {
  const { history, families, papers } = analysis;
  const titles = new Map(analysis.topics.map((topic) => [topic.id, topic.title]));
  const questions = new Map(analysis.questions.map((question) => [question.id, question]));
  const papersById = new Map(papers.map((paper) => [paper.id, paper]));
  const rows = [...history.topic_history].sort((a, b) => b.offered_marks - a.offered_marks || b.papers - a.papers);
  const paperName = (paper?: Paper) => [paper?.year, paper?.session].filter(Boolean).join(" ") || "Unidentified sitting";

  return (
    <section className="exam-section-stack" aria-labelledby="exam-pattern-heading">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h3 id="exam-pattern-heading">Historical examination patterns</h3>
          {papers.length > 0 && (
            <p className="muted">
              {history.frequency_papers} papers in frequency counts · {history.marks_papers} with reconciled offered marks ·{" "}
              {history.required_papers} with verified selection totals
            </p>
          )}
        </div>
        {papers.length > 0 && (
          <span className="badge tabular">{papers.length} paper{papers.length === 1 ? "" : "s"}</span>
        )}
      </div>

      {papers.length === 0 ? (
        <p className="muted">Upload past examination papers to compare marks, recurrence and formats.</p>
      ) : (
        <>
          <div className="metric-strip">
            <div className="metric-cell">
              <span className="metric-label">Frequency papers</span>
              <span className="metric-value">{history.frequency_papers}</span>
            </div>
            <div className="metric-cell">
              <span className="metric-label">Reconciled marks</span>
              <span className="metric-value">{history.marks_papers}</span>
            </div>
            <div className="metric-cell">
              <span className="metric-label">Total offered marks</span>
              <span className="metric-value">{history.offered_marks}</span>
            </div>
            <div className="metric-cell">
              <span className="metric-label">Unallocated marks</span>
              <span className="metric-value">{history.unallocated_marks}</span>
            </div>
          </div>

          <p className="muted">
            Offered marks include every printed option. Required ranges reflect valid selections. Shared or unmapped marks are reported without assigning them to a topic.
          </p>

          <div className="table-wrap">
            <table className="data-table">
              <caption>Topic frequency and marks across eligible papers</caption>
              <thead>
                <tr>
                  <th scope="col">Topic</th>
                  <th scope="col" className="num-col">Items</th>
                  <th scope="col" className="num-col">Papers</th>
                  <th scope="col" className="num-col">Offered marks</th>
                  <th scope="col" className="num-col">Required range</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.topic_id}>
                    <th scope="row">
                      {titles.get(row.topic_id)}
                      {row.evidence.length > 0 && (
                        <details>
                          <summary>Sources</summary>
                          <ExamSources refs={row.evidence} context={context} />
                        </details>
                      )}
                    </th>
                    <td className="num-col">{row.question_count}</td>
                    <td className="num-col">{row.papers}/{history.frequency_papers}</td>
                    <td className="num-col">
                      <span>{history.marks_papers ? row.offered_marks : "—"}</span>
                      {history.offered_marks > 0 && (
                        <meter
                          className="exam-mark-bar"
                          min={0}
                          max={history.offered_marks}
                          value={row.offered_marks}
                          aria-label={"Offered marks for " + titles.get(row.topic_id)}
                        />
                      )}
                    </td>
                    <td className="num-col">
                      {history.required_papers ? row.required_min + "–" + row.required_max : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {history.years.length > 0 && (
            <details>
              <summary>Year by year breakdown ({history.years.length})</summary>
              <ul className="exam-list">
                {history.years.map((row) => (
                  <li key={row.year}>
                    <strong>{row.year}</strong>
                    <span className="muted"> · {row.papers} papers · {row.questions} items · {row.offered_marks} offered marks</span>
                    <ul className="line-list" style={{ marginTop: 8 }}>
                      {row.topics.filter((topic) => topic.question_count || topic.offered_marks).map((topic) => (
                        <li key={topic.topic_id}>
                          {titles.get(topic.topic_id)} · {topic.question_count} items · {topic.offered_marks} offered marks
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <details>
            <summary>Question types and topic combinations</summary>
            <dl className="exam-counts">
              {Object.entries(history.question_types).map(([kind, count]) => (
                <div key={kind}>
                  <dt>{questionKinds[kind as QuestionKind]}</dt>
                  <dd>{count}</dd>
                </div>
              ))}
              {Object.entries(history.modalities).map(([label, count]) => (
                <div key={"modality-" + label}>
                  <dt>{label} modality</dt>
                  <dd>{count}</dd>
                </div>
              ))}
            </dl>
            {history.co_occurrence.length > 0 && (
              <ul className="line-list">
                {history.co_occurrence.map(([first, second, count]) => (
                  <li key={first + second}>
                    {titles.get(first)} + {titles.get(second)} · {count} papers
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}

      <div className="section-block" style={{ paddingBottom: 0 }}>
        <h4>Observed exam structures</h4>
        {history.structures.length === 0 ? (
          <p className="muted">No complete choice structure has sufficient verified evidence.</p>
        ) : (
          <ul className="exam-list" style={{ marginTop: 8 }}>
            {history.structures.map((structure) => (
              <li key={structure.description}>
                <strong>{structure.description}</strong>
                <p className="muted">{structure.paper_ids.map((id) => paperName(papersById.get(id))).join(", ")}</p>
                <ExamSources refs={structure.sources} context={context} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {history.structure_inference && (
        <div className="info-banner">
          <strong>Preparation inference:</strong> {history.structure_inference}
        </div>
      )}

      {analysis.insight && (
        <div className="surface-panel">
          <p>{analysis.insight.text}</p>
          <ExamSources refs={analysis.insight.sources} context={context} />
        </div>
      )}

      <details>
        <summary>Paper inventory and instructions ({papers.length})</summary>
        <ul className="exam-list">
          {papers.map((paper) => (
            <li key={paper.id}>
              <strong>{paperName(paper)}</strong>
              <p className="muted">
                {context.documents.get(paper.document_id)?.filename ?? paper.course_name} · {paper.course_code ?? "Code unavailable"}
              </p>
              <p className="muted">
                {paper.duration_minutes === null ? "Duration unavailable" : paper.duration_minutes + " min"} ·{" "}
                {paper.total_marks === null ? "Declared total unavailable" : paper.total_marks + " declared marks"} ·{" "}
                {paper.duplicate_of ? "Duplicate or possible rescan" : paper.frequency_eligible ? "Included in frequency" : "Excluded from historical totals"}
              </p>
              <p>{ruleLabel(paper.rule)}</p>
              {paper.sections.length > 0 && (
                <ul className="line-list" style={{ marginTop: 8 }}>
                  {paper.sections.map((section) => (
                    <li key={section.id}>{section.title} · {ruleLabel(section.rule)}</li>
                  ))}
                </ul>
              )}
              <ExamSources refs={paper.instructions.length ? paper.instructions : Object.values(paper.fields).slice(0, 3)} context={context} />
            </li>
          ))}
        </ul>
      </details>

      <div>
        <h4>Recurring question families</h4>
        {families.length === 0 ? (
          <p className="muted">No recurring families could be verified across eligible papers.</p>
        ) : (
          <ul className="exam-list" style={{ marginTop: 8 }}>
            {families.map((family) => (
              <li key={family.id}>
                <div className="toolbar-between">
                  <div>
                    <strong>{family.title}</strong>
                    <p className="muted">{family.appearances} sittings · {family.years.join(", ")}</p>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onFamily(family.id)}>
                    Filter bank to this family
                  </button>
                </div>
                <details>
                  <summary>Compare original questions</summary>
                  <ul className="exam-list">
                    {family.members.map((member) => {
                      const question = questions.get(member.question_id);
                      if (!question) return null;
                      return (
                        <li key={member.question_id}>
                          {paperName(papersById.get(question.paper_id))} · Question {question.label} · {member.relation.replaceAll("_", " ")}
                          <ExamSources refs={question.sources} context={context} />
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
