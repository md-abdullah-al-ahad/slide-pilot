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
    <section aria-labelledby="exam-pattern-heading">
      <h3 id="exam-pattern-heading">Historical examination patterns</h3>
      {papers.length === 0 ? <p className="muted">Upload past examination papers to compare marks, recurrence and formats.</p> : (
        <>
          <p>
            {history.frequency_papers} papers in frequency counts · {history.marks_papers} with reconciled offered marks ·{" "}
            {history.required_papers} with verified selection totals
          </p>
          <p className="muted">Offered marks include every printed option. Required ranges reflect valid selections. Shared or unmapped marks are reported without assigning them to a topic.</p>
          <div className="table-wrap">
            <table className="slide-table">
              <caption>Topic frequency and marks across eligible papers</caption>
              <thead><tr><th scope="col">Topic</th><th scope="col">Items</th><th scope="col">Papers</th><th scope="col">Offered marks</th><th scope="col">Required range</th></tr></thead>
              <tbody>
                {rows.map((row) => <tr key={row.topic_id}>
                  <th scope="row">{titles.get(row.topic_id)}</th><td>{row.question_count}</td><td>{row.papers}/{history.frequency_papers}</td>
                  <td>
                    {history.marks_papers ? row.offered_marks : "—"}
                    {history.offered_marks > 0 && <meter className="exam-mark-bar" min={0} max={history.offered_marks} value={row.offered_marks}
                      aria-label={"Offered marks for " + titles.get(row.topic_id)} />}
                    {row.evidence.length > 0 && <details><summary>Sources</summary><ExamSources refs={row.evidence} context={context} /></details>}
                  </td>
                  <td>{history.required_papers ? row.required_min + "–" + row.required_max : "—"}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <p>Offered marks across all topics and unallocated items: <strong>{history.offered_marks}</strong>. Unallocated: <strong>{history.unallocated_marks}</strong>.</p>
          {history.years.length > 0 && <details>
            <summary>Year by year</summary>
            <ul className="exam-list">
              {history.years.map((row) => <li key={row.year}>
                <strong>{row.year}</strong> · {row.papers} papers · {row.questions} items · {row.offered_marks} offered marks
                <ul>
                  {row.topics.filter((topic) => topic.question_count || topic.offered_marks).map((topic) =>
                    <li key={topic.topic_id}>{titles.get(topic.topic_id)} · {topic.question_count} items · {topic.offered_marks} offered marks</li>)}
                </ul>
              </li>)}
            </ul>
          </details>}
          <details>
            <summary>Question types and topic combinations</summary>
            <dl className="exam-counts">
              {Object.entries(history.question_types).map(([kind, count]) => <div key={kind}><dt>{questionKinds[kind as QuestionKind]}</dt><dd>{count}</dd></div>)}
              {Object.entries(history.modalities).map(([label, count]) => <div key={"modality-" + label}><dt>{label} modality</dt><dd>{count}</dd></div>)}
            </dl>
            {history.co_occurrence.length > 0 && <ul>
              {history.co_occurrence.map(([first, second, count]) => <li key={first + second}>
                {titles.get(first)} + {titles.get(second)} · {count} papers
              </li>)}
            </ul>}
          </details>
        </>
      )}
      <h4>Observed exam structures</h4>
      {history.structures.length === 0 && <p className="muted">No complete choice structure has sufficient verified evidence.</p>}
      <ul className="exam-list">
        {history.structures.map((structure) => <li key={structure.description}>
          <strong>{structure.description}</strong><p>{structure.paper_ids.map((id) => paperName(papersById.get(id))).join(", ")}</p>
          <ExamSources refs={structure.sources} context={context} />
        </li>)}
      </ul>
      {history.structure_inference && <>
        <h4>Preparation inference</h4><p>{history.structure_inference}</p>
      </>}
      {analysis.insight && <><p>{analysis.insight.text}</p><ExamSources refs={analysis.insight.sources} context={context} /></>}
      <details>
        <summary>Paper inventory and instructions</summary>
        <ul className="exam-list">
          {papers.map((paper) => <li key={paper.id}>
            <strong>{paperName(paper)}</strong>
            <p>{context.documents.get(paper.document_id)?.filename ?? paper.course_name} · {paper.course_code ?? "Code unavailable"}</p>
            <p className="muted">
              {paper.duration_minutes === null ? "Duration unavailable" : paper.duration_minutes + " min"} ·{" "}
              {paper.total_marks === null ? "Declared total unavailable" : paper.total_marks + " declared marks"} ·{" "}
              {paper.duplicate_of ? "Duplicate or possible rescan" : paper.frequency_eligible ? "Included in frequency" : "Excluded from historical totals"}
            </p>
            <p>{ruleLabel(paper.rule)}</p>
            {paper.sections.length > 0 && <ul>
              {paper.sections.map((section) => <li key={section.id}>{section.title} · {ruleLabel(section.rule)}</li>)}
            </ul>}
            <ExamSources refs={paper.instructions.length ? paper.instructions : Object.values(paper.fields).slice(0, 3)} context={context} />
          </li>)}
        </ul>
      </details>
      <h4>Recurring question families</h4>
      {families.length === 0 && <p className="muted">No recurring families could be verified across eligible papers.</p>}
      <ul className="exam-list">
        {families.map((family) => <li key={family.id}>
          <strong>{family.title}</strong>
          <p>{family.appearances} sittings · {family.years.join(", ")}</p>
          <details>
            <summary>Compare original questions</summary>
            <ul className="exam-list">{family.members.map((member) => {
              const question = questions.get(member.question_id);
              if (!question) return null;
              return <li key={member.question_id}>
                {paperName(papersById.get(question.paper_id))} · Question {question.label} · {member.relation.replaceAll("_", " ")}
                <ExamSources refs={question.sources} context={context} />
              </li>;
            })}</ul>
          </details>
          <button className="btn btn-secondary" onClick={() => onFamily(family.id)}>Filter bank to this family</button>
        </li>)}
      </ul>
    </section>
  );
}
