import type { FormEvent } from "react";
import type { AnalysisResult, Concept, Corrections, Topic } from "../api/exams";
import { ExamSources } from "./ExamSources";
import type { SourceContext } from "./ExamSources";

const concepts: Record<Concept, string> = {
  theoretical: "Theoretical", mathematical: "Mathematical", practical: "Practical", unspecified: "Unspecified",
};
const preparationOptions = ["New to topic", "Very weak", "Some familiarity", "Can explain basics", "Can solve typical problems", "Confident"];

function coverageBadge(coverage: string) {
  if (coverage === "complete") return "badge badge-success";
  if (coverage === "partial") return "badge badge-warn";
  if (coverage === "missing") return "badge badge-danger";
  return "badge";
}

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
  const completeCount = analysis.topic_assessments.filter((row) => row.coverage === "complete").length;
  const partialCount = analysis.topic_assessments.filter((row) => row.coverage === "partial").length;
  const missingCount = analysis.topic_assessments.filter((row) => row.coverage === "missing").length;

  return (
    <section className="exam-section-stack" aria-labelledby="exam-syllabus-heading">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h3 id="exam-syllabus-heading">Syllabus and coverage</h3>
          <p className="muted">Current syllabus · {analysis.syllabus_title}</p>
        </div>
        <span className="badge">{analysis.topics.length} topics</span>
      </div>

      <div className="metric-strip">
        <div className="metric-cell">
          <span className="metric-label">Syllabus topics</span>
          <span className="metric-value">{analysis.topics.length}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-label">Complete notes</span>
          <span className="metric-value">{completeCount}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-label">Partial notes</span>
          <span className="metric-value">{partialCount}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-label">Missing notes</span>
          <span className="metric-value">{missingCount}</span>
        </div>
      </div>

      {!analysis.topics.length && <p className="muted">Review the source before relying on syllabus coverage.</p>}
      <SyllabusTree root={null} children={children} assessments={assessments} context={context} />

      {analysis.prerequisites.length > 0 && (
        <details>
          <summary>Prerequisites ({analysis.prerequisites.length})</summary>
          <ul className="line-list">
            {analysis.prerequisites.map((edge) => (
              <li key={edge.topic_id + edge.prerequisite_id}>
                <strong>{byId.get(edge.topic_id)?.title}</strong> requires <strong>{byId.get(edge.prerequisite_id)?.title}</strong>
                <ExamSources refs={[edge.source]} context={context} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {analysis.outside_material.length > 0 && (
        <details>
          <summary>Material outside the current syllabus ({analysis.outside_material.length})</summary>
          <ul className="line-list">
            {analysis.outside_material.map((entry, index) => (
              <li key={index}>
                {entry.source.quote}
                <ExamSources refs={[entry.source]} context={context} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {analysis.topic_assessments.length > 0 && (
        <div className="exam-section-stack">
          <div className="section-header" style={{ marginBottom: 0 }}>
            <div>
              <h4>Academic importance and preparation priority</h4>
              <p className="muted">
                Academic importance comes from syllabus evidence. Preparation priority also uses verified history and any self-assessment you enter. Score policy {analysis.scoring.version}.
              </p>
            </div>
            <span className="muted">Run analysis again to apply preparation changes.</span>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <caption>Ranked topics</caption>
              <thead>
                <tr>
                  <th scope="col">Topic</th>
                  <th scope="col" className="num-col">Academic</th>
                  <th scope="col" className="num-col">Priority</th>
                  <th scope="col">Preparation level</th>
                </tr>
              </thead>
              <tbody>
                {analysis.topic_assessments.map((row) => {
                  const topic = byId.get(row.topic_id)!;
                  return (
                    <tr key={topic.id}>
                      <th scope="row">
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                          <span>{topic.title}</span>
                          {topic.emphasis === "core" && <span className="badge badge-core">Core</span>}
                        </div>
                        <details>
                          <summary>Evidence and recommendation</summary>
                          <p style={{ marginTop: 6 }}>{row.recommendation}</p>
                          <dl className="exam-counts">
                            {Object.entries(row.academic_components).map(([name, value]) => (
                              <div key={name}>
                                <dt>Academic · {name.replaceAll("_", " ")}</dt>
                                <dd>{value}</dd>
                              </div>
                            ))}
                            {Object.entries(row.priority_components).map(([name, value]) => (
                              <div key={name}>
                                <dt>Priority · {name.replaceAll("_", " ")}</dt>
                                <dd>{value}</dd>
                              </div>
                            ))}
                          </dl>
                          <ExamSources refs={row.evidence} context={context} />
                        </details>
                        <TopicCorrection topic={topic} topics={analysis.topics} busy={busy} onCorrect={onCorrect} />
                      </th>
                      <td className="num-col">{row.academic_importance}</td>
                      <td className="num-col"><strong>{row.preparation_priority}</strong></td>
                      <td>
                        <select
                          aria-label={"Preparation level for " + topic.title}
                          value={preparation[topic.id] ?? ""}
                          onChange={(event) => onPreparation(topic.id, event.target.value)}
                        >
                          <option value="">Unspecified</option>
                          {preparationOptions.map((label, index) => (
                            <option key={label} value={index}>{label}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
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
        const coverage = assessment?.coverage ?? "uncertain";
        return (
          <li key={topic.id}>
            <div className="exam-tree-node-row">
              <strong>{topic.title}</strong>
              <span className="badge">{concepts[topic.concept]}</span>
              <span className={coverageBadge(coverage)}>{coverage}</span>
            </div>
            <details>
              <summary>Syllabus and material sources</summary>
              <ExamSources refs={[topic.source]} context={context} />
              {assessment?.matches.map((match, index) => (
                <div key={index} style={{ marginTop: 6 }}>
                  <p className="muted">{match.relation.replaceAll("_", " ")} · {match.source.quote}</p>
                  <ExamSources refs={[match.source]} context={context} />
                </div>
              ))}
            </details>
            <SyllabusTree root={topic.id} children={children} assessments={assessments} context={context} />
          </li>
        );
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
    onCorrect({
      topics: {
        [topic.id]: {
          title: String(data.get("title")),
          concept: data.get("concept") as Concept,
          emphasis: data.get("emphasis") as Topic["emphasis"],
          parent_id: String(data.get("parent")) || null,
        },
      },
    });
  }
  return (
    <details>
      <summary>Correct topic</summary>
      <form className="exam-filter-grid" onSubmit={submit}>
        <label className="field">Title<input name="title" defaultValue={topic.title} required maxLength={180} /></label>
        <label className="field">Parent
          <select name="parent" defaultValue={topic.parent_id ?? ""}>
            <option value="">Top level</option>
            {topics.filter((item) => item.id !== topic.id).map((item) => (
              <option value={item.id} key={item.id}>{item.title}</option>
            ))}
          </select>
        </label>
        <label className="field">Concept type
          <select name="concept" defaultValue={topic.concept}>
            {Object.entries(concepts).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="field">Syllabus emphasis
          <select name="emphasis" defaultValue={topic.emphasis}>
            <option value="standard">Standard</option>
            <option value="core">Core</option>
          </select>
        </label>
        <button className="btn btn-primary btn-sm" disabled={busy}>Save topic correction</button>
      </form>
    </details>
  );
}
