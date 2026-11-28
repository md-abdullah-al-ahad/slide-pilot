import type { FormEvent } from "react";
import type { AnalysisResult, Concept, Corrections, Topic } from "../api/exams";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";

const concepts: Record<Concept, string> = {
  theoretical: "Theoretical", mathematical: "Mathematical", practical: "Practical", unspecified: "Unspecified",
};
const preparationOptions = ["New to topic", "Very weak", "Some familiarity", "Can explain basics", "Can solve typical problems", "Confident"];

export function ExamSyllabus({ analysis, context, preparation, onPreparation, busy, onCorrect }: {
  analysis: AnalysisResult; context: SourceContext; preparation: Record<string, number>;
  onPreparation: (id: string, value: string) => void;
  busy: boolean; onCorrect: (edits: Corrections) => void;
}) {
  const byId = new Map(analysis.topics.map((topic) => [topic.id, topic]));
  const assessments = new Map(analysis.topic_assessments.map((row) => [row.topic_id, row]));
  const children = new Map<string | null, Topic[]>();
  for (const topic of analysis.topics) {
    const items = children.get(topic.parent_id) ?? [];
    items.push(topic);
    children.set(topic.parent_id, items);
  }
  return (
    <section aria-labelledby="exam-syllabus-heading">
      <h3 id="exam-syllabus-heading">Syllabus and coverage</h3>
      <p>Current syllabus · {analysis.syllabus_title}</p>
      {!analysis.topics.length && <p className="muted">Review the source before relying on syllabus coverage.</p>}
      <SyllabusTree root={null} children={children} assessments={assessments} context={context} />
      {analysis.prerequisites.length > 0 && <details>
        <summary>Prerequisites</summary>
        <ul>{analysis.prerequisites.map((edge) => <li key={edge.topic_id + edge.prerequisite_id}>
          {byId.get(edge.topic_id)?.title} requires {byId.get(edge.prerequisite_id)?.title}
          <ExamSources refs={[edge.source]} context={context} />
        </li>)}</ul>
      </details>}
      {analysis.outside_material.length > 0 && <details>
        <summary>Material outside the current syllabus</summary>
        <ul>{analysis.outside_material.map((entry, index) => <li key={index}>
          {entry.source.quote}<ExamSources refs={[entry.source]} context={context} />
        </li>)}</ul>
      </details>}
      {analysis.topic_assessments.length > 0 && <>
        <h4>Academic importance and preparation priority</h4>
        <p className="muted">Academic importance comes from syllabus evidence. Preparation priority also uses verified history and any self-assessment you enter. Score policy {analysis.scoring.version}.</p>
        <div className="table-wrap">
          <table className="slide-table">
            <caption>Ranked topics</caption>
            <thead><tr><th scope="col">Topic</th><th scope="col">Academic</th><th scope="col">Priority</th><th scope="col">Preparation level</th></tr></thead>
            <tbody>{analysis.topic_assessments.map((row) => {
              const topic = byId.get(row.topic_id)!;
              return <tr key={topic.id}>
                <th scope="row">{topic.title}
                  <details><summary>Evidence and recommendation</summary>
                    <p>{row.recommendation}</p>
                    <dl className="exam-counts">
                      {Object.entries(row.academic_components).map(([name, value]) => <div key={name}><dt>Academic · {name.replaceAll("_", " ")}</dt><dd>{value}</dd></div>)}
                      {Object.entries(row.priority_components).map(([name, value]) => <div key={name}><dt>Priority · {name.replaceAll("_", " ")}</dt><dd>{value}</dd></div>)}
                    </dl>
                    <ExamSources refs={row.evidence} context={context} />
                  </details>
                  <TopicCorrection topic={topic} topics={analysis.topics} busy={busy} onCorrect={onCorrect} />
                </th>
                <td>{row.academic_importance}</td><td>{row.preparation_priority}</td>
                <td><select aria-label={"Preparation level for " + topic.title} value={preparation[topic.id] ?? ""}
                  onChange={(event) => onPreparation(topic.id, event.target.value)}>
                  <option value="">Unspecified</option>{preparationOptions.map((label, index) => <option key={label} value={index}>{label}</option>)}
                </select></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <p className="muted">Run analysis again to apply preparation changes.</p>
      </>}
    </section>
  );
}

function SyllabusTree({ root, children, assessments, context }: {
  root: string | null; children: Map<string | null, Topic[]>;
  assessments: Map<string, AnalysisResult["topic_assessments"][number]>; context: SourceContext;
}) {
  const topics = children.get(root);
  if (!topics?.length) return null;
  return (
    <ul className="exam-tree">
      {topics.map((topic) => {
        const assessment = assessments.get(topic.id);
        return <li key={topic.id}>
          <strong>{topic.title}</strong> <span className="muted">· {concepts[topic.concept]} · {assessment?.coverage ?? "uncertain"}</span>
          <details><summary>Syllabus and material sources</summary>
            <ExamSources refs={[topic.source]} context={context} />
            {assessment?.matches.map((match, index) => <div key={index}>
              <p className="muted">{match.relation.replaceAll("_", " ")} · {match.source.quote}</p>
              <ExamSources refs={[match.source]} context={context} />
            </div>)}
          </details>
          <SyllabusTree root={topic.id} children={children} assessments={assessments} context={context} />
        </li>;
      })}
    </ul>
  );
}

function TopicCorrection({ topic, topics, busy, onCorrect }: {
  topic: Topic; topics: Topic[]; busy: boolean; onCorrect: (input: Corrections) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onCorrect({ topics: { [topic.id]: {
      title: String(data.get("title")), concept: data.get("concept") as Concept,
      emphasis: data.get("emphasis") as Topic["emphasis"], parent_id: String(data.get("parent")) || null,
    } } });
  }
  return (
    <details>
      <summary>Correct topic</summary>
      <form className="exam-filter-grid" onSubmit={submit}>
        <label className="field">Title<input name="title" defaultValue={topic.title} required maxLength={180} /></label>
        <label className="field">Parent<select name="parent" defaultValue={topic.parent_id ?? ""}>
          <option value="">Top level</option>
          {topics.filter((item) => item.id !== topic.id).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select></label>
        <label className="field">Concept type<select name="concept" defaultValue={topic.concept}>
          {Object.entries(concepts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="field">Syllabus emphasis<select name="emphasis" defaultValue={topic.emphasis}>
          <option value="standard">Standard</option><option value="core">Core</option>
        </select></label>
        <button className="btn btn-primary" disabled={busy}>Save topic correction</button>
      </form>
    </details>
  );
}
