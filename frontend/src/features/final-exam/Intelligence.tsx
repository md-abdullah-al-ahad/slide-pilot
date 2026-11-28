import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  type AnalysisResult,
  type Assessment,
  type Paper,
  type Topic,
} from "@/api/exams";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AnalysisPicker, AnalysisState } from "./AnalysisState";
import { EvidenceReview, TopicCorrection } from "./EvidenceCorrections";
import {
  ActionLink,
  ExamHeader,
  ExamSection,
  Message,
  disclosureClass,
} from "./ExamUi";
import { examPath, humanize } from "./paths";
import { SourceEvidence } from "./SourceEvidence";
import { useAnalysis } from "./useAnalysis";
import { PrioritySettings } from "./PrioritySettings";
import { useCorrection } from "./useCorrection";

type AnalysisProps = { course: string; id: string; analysis: AnalysisResult };

const views = {
  syllabus: "Syllabus coverage",
  priorities: "Topic priorities",
  patterns: "Exam patterns",
  structure: "Exam structure",
  review: "Evidence review",
};

export function Intelligence({ course }: { course: string }) {
  const model = useAnalysis(course);
  return (
    <>
      <ExamHeader
        title="Exam Intelligence"
        meta={model.result.data?.syllabus_title}
      >
        <ActionLink to={examPath(course, "final", { analysis: model.id })}>
          Final Exam overview
        </ActionLink>
      </ExamHeader>
      <AnalysisPicker model={model} />
      {model.result.data ? (
        <IntelligenceViews
          key={model.id}
          course={course}
          id={model.id}
          analysis={model.result.data}
        />
      ) : (
        <AnalysisState course={course} model={model} />
      )}
    </>
  );
}

function IntelligenceViews({ course, id, analysis }: AnalysisProps) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") ?? "syllabus";
  const edit = useCorrection(course, id);
  return (
    <Tabs
      value={Object.hasOwn(views, view) ? view : "syllabus"}
      onValueChange={(value) => {
        const next = new URLSearchParams(params);
        next.set("view", value);
        setParams(next);
      }}
      className="min-w-0 gap-4"
    >
      <TabsList
        variant="line"
        aria-label="Examination analysis views"
        className="h-auto! w-auto max-w-full flex-wrap justify-start gap-y-2"
      >
        {Object.entries(views).map(([value, title]) => (
          <TabsTrigger key={value} value={value} className="h-8! flex-none">
            {title}
            {value === "review" &&
              analysis.notices.length > 0 &&
              ` · ${analysis.notices.length}`}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="syllabus">
        <Coverage course={course} analysis={analysis} edit={edit} />
      </TabsContent>
      <TabsContent value="priorities">
        <Priorities course={course} id={id} analysis={analysis} />
      </TabsContent>
      <TabsContent value="patterns">
        <Patterns course={course} id={id} analysis={analysis} />
      </TabsContent>
      <TabsContent value="structure">
        <Structure course={course} analysis={analysis} />
      </TabsContent>
      <TabsContent value="review">
        <EvidenceReview course={course} analysis={analysis} edit={edit} />
      </TabsContent>
    </Tabs>
  );
}

function Coverage({
  course,
  analysis,
  edit,
}: {
  course: string;
  analysis: AnalysisResult;
  edit: ReturnType<typeof useCorrection>;
}) {
  const assessments = new Map(
    analysis.topic_assessments.map((row) => [row.topic_id, row]),
  );
  const topics = new Map(
    analysis.topics.map((topic) => [topic.id, topic.title]),
  );
  const children = new Map<string | null, Topic[]>();
  for (const topic of analysis.topics) {
    const entries = children.get(topic.parent_id) ?? [];
    entries.push(topic);
    children.set(topic.parent_id, entries);
  }
  function renderTopic(topic: Topic) {
    const row = assessments.get(topic.id);
    const depend = analysis.prerequisites.filter(
      (item) => item.topic_id === topic.id,
    );
    return (
      <li key={topic.id} className="px-3">
        <details>
          <summary className={disclosureClass}>
            <span className="min-w-0 flex-1 wrap-anywhere">{topic.title}</span>
            <span className="shrink-0 text-xs font-normal text-muted-foreground">
              {row ? humanize(row.coverage) : "Unassessed"}
            </span>
          </summary>
          <div className="flex flex-col gap-2 border-t py-2 pl-3">
            {row?.recommendation && (
              <p className="text-sm">{row.recommendation}</p>
            )}
            <Message>
              {humanize(topic.concept)} · {humanize(topic.emphasis)} emphasis
            </Message>
            <SourceEvidence
              course={course}
              sources={[topic.source]}
              label="Syllabus"
            />
            {row?.matches.map((match, i) => (
              <SourceEvidence
                key={i}
                course={course}
                sources={[match.source]}
                label={humanize(match.relation)}
              />
            ))}
            {depend.map((edge) => (
              <div
                className="flex flex-wrap items-center gap-2"
                key={edge.prerequisite_id}
              >
                <Message>
                  Prerequisite · {topics.get(edge.prerequisite_id)}
                </Message>
                <SourceEvidence course={course} sources={[edge.source]} />
              </div>
            ))}
            <TopicCorrection
              course={course}
              topic={topic}
              topics={analysis.topics}
              edit={edit}
            />
          </div>
        </details>
        {children.has(topic.id) && (
          <ul className="ml-3 divide-y border-t border-l">
            {children.get(topic.id)?.map(renderTopic)}
          </ul>
        )}
      </li>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-semibold">Syllabus coverage</h2>
        <Message>
          {analysis.topics.length} topics · Expand a topic to inspect matches
          and prerequisites.
        </Message>
      </div>
      {!analysis.topics.length && (
        <Message>
          No topics were extracted. Review the syllabus evidence.
        </Message>
      )}
      <ul className="divide-y rounded-md border empty:hidden">
        {children.get(null)?.map(renderTopic)}
      </ul>
      <ExamSection title="Outside or uncertain material">
        {analysis.outside_material.length ? (
          <ul className="divide-y">
            {analysis.outside_material.map(({ relation, source }, i) => (
              <li key={i} className="flex flex-col gap-2 py-2">
                <Message>{humanize(relation)}</Message>
                <SourceEvidence course={course} sources={[source]} />
              </li>
            ))}
          </ul>
        ) : (
          <Message>No material was classified outside the syllabus.</Message>
        )}
      </ExamSection>
    </div>
  );
}

const priorityColumns = {
  topic: "Topic",
  academic: "Academic importance",
  exam: "Exam priority",
  marks: "Offered marks",
  recurrence: "Recurring families",
  coverage: "Coverage",
};

function Priorities({ course, id, analysis }: AnalysisProps) {
  const [sort, setSort] = useState<{
    key: keyof typeof priorityColumns;
    asc: boolean;
  }>({ key: "exam", asc: false });
  const [selected, setSelected] = useState<string>();
  const topics = new Map(
    analysis.topics.map((topic) => [topic.id, topic.title]),
  );
  const historical = new Map(
    analysis.history.topic_history.map((row) => [row.topic_id, row]),
  );
  function value(row: Assessment, key: keyof typeof priorityColumns) {
    const history = historical.get(row.topic_id);
    return {
      topic: topics.get(row.topic_id) ?? "",
      academic: row.academic_importance,
      exam: row.preparation_priority,
      marks: history?.offered_marks ?? 0,
      recurrence: history?.recurring_families ?? 0,
      coverage: row.coverage,
    }[key];
  }
  const rows = [...analysis.topic_assessments].sort((a, b) => {
    const first = value(a, sort.key),
      second = value(b, sort.key);
    return (
      (typeof first === "number" && typeof second === "number"
        ? first - second
        : String(first).localeCompare(String(second))) * (sort.asc ? 1 : -1)
    );
  });
  const details = rows.find((row) => row.topic_id === selected);
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-semibold">Topic priorities</h2>
      <Message>
        Scores use a 100-point scale. Exam priority combines academic
        importance, historical evidence, and preparation where available. It is
        a study ranking.
      </Message>
      <div className="rounded-md border">
        <Table aria-label="Topic priorities">
          <TableHeader>
            <TableRow>
              {(
                Object.keys(priorityColumns) as (keyof typeof priorityColumns)[]
              ).map((key) => (
                <TableHead
                  key={key}
                  aria-sort={
                    key === sort.key
                      ? sort.asc
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <button
                    type="button"
                    className="flex items-center gap-1 py-1 hover:underline"
                    onClick={() =>
                      setSort({
                        key,
                        asc:
                          sort.key === key
                            ? !sort.asc
                            : key === "topic" || key === "coverage",
                      })
                    }
                  >
                    {priorityColumns[key]}
                    {key === sort.key &&
                      (sort.asc ? (
                        <ArrowUp size={12} />
                      ) : (
                        <ArrowDown size={12} />
                      ))}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.topic_id}>
                <TableCell className="min-w-36 whitespace-normal">
                  <button
                    type="button"
                    aria-expanded={row.topic_id === selected}
                    className="text-left font-medium hover:underline"
                    onClick={() =>
                      setSelected(
                        selected === row.topic_id ? undefined : row.topic_id,
                      )
                    }
                  >
                    {topics.get(row.topic_id)}
                  </button>
                </TableCell>
                <TableCell className="tabular-nums">
                  {row.academic_importance}
                </TableCell>
                <TableCell className="tabular-nums">
                  {row.preparation_priority}
                </TableCell>
                <TableCell className="tabular-nums">
                  {analysis.history.marks_papers ? value(row, "marks") : "—"}
                </TableCell>
                <TableCell className="tabular-nums">
                  {analysis.history.frequency_papers
                    ? value(row, "recurrence")
                    : "—"}
                </TableCell>
                <TableCell>{humanize(row.coverage)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <PrioritySettings course={course} id={id} analysis={analysis} />
      {details && (
        <ExamSection
          title={`${topics.get(details.topic_id)} · Score explanation`}
        >
          <p className="text-sm">{details.recommendation}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["Academic importance", details.academic_components],
              ["Exam preparation priority", details.priority_components],
            ].map(([label, components]) => (
              <div key={String(label)}>
                <h3 className="text-sm font-medium">{String(label)}</h3>
                <dl className="divide-y">
                  {Object.entries(components).map(([key, number]) => (
                    <div
                      className="flex justify-between gap-3 py-1 text-sm"
                      key={key}
                    >
                      <dt>{humanize(key)}</dt>
                      <dd className="tabular-nums">{number}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <SourceEvidence course={course} sources={details.evidence} />
          <Message>
            Scoring policy {analysis.scoring.version} ·{" "}
            {details.evidence.length} linked evidence references
          </Message>
        </ExamSection>
      )}
    </div>
  );
}

function Patterns({ course, id, analysis }: AnalysisProps) {
  const history = analysis.history;
  const topics = new Map(
    analysis.topics.map((topic) => [topic.id, topic.title]),
  );
  const ranked = [...history.topic_history]
    .filter((row) => row.question_count || row.offered_marks)
    .sort(
      (a, b) =>
        b.offered_marks - a.offered_marks ||
        b.question_count - a.question_count,
    );
  const recurring = analysis.families.filter(
    (family) => family.appearances >= 2,
  );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div>
        <h2 className="font-semibold">Exam patterns</h2>
        <Message>
          {history.frequency_papers} papers eligible for frequency ·{" "}
          {history.marks_papers} with reconciled offered marks ·{" "}
          {history.required_papers} with valid required-mark rules
        </Message>
      </div>
      {!history.frequency_papers && (
        <Message>
          Historical patterns require usable past examination papers.
        </Message>
      )}
      <Message>
        Offered marks include optional questions. Required ranges apply only to
        papers with validated selection rules. {history.unallocated_marks}{" "}
        offered marks had no unambiguous topic attribution.
      </Message>
      {ranked.length > 0 && (
        <div className="rounded-md border">
          <Table aria-label="Historical topic marks">
            <TableHeader>
              <TableRow>
                {[
                  "Topic",
                  "Questions",
                  "Papers",
                  "Offered marks",
                  "Required range",
                  "Recurring families",
                ].map((heading) => (
                  <TableHead key={heading}>{heading}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ranked.map((row) => (
                <TableRow key={row.topic_id}>
                  <TableCell className="min-w-36 whitespace-normal">
                    <details>
                      <summary className="cursor-pointer">
                        {topics.get(row.topic_id)}
                      </summary>
                      <div className="py-2">
                        <SourceEvidence
                          course={course}
                          sources={row.evidence}
                        />
                      </div>
                    </details>
                  </TableCell>
                  <TableCell>{row.question_count}</TableCell>
                  <TableCell>{row.papers}</TableCell>
                  <TableCell>
                    {history.marks_papers ? row.offered_marks : "—"}
                  </TableCell>
                  <TableCell>
                    {history.required_papers
                      ? `${row.required_min}–${row.required_max}`
                      : "—"}
                  </TableCell>
                  <TableCell>{row.recurring_families}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {history.years.length > 0 && (
        <ExamSection title="Year-by-year evidence">
          {history.years.length > 1 && (
            <ChartContainer
              config={{
                papers: { label: "Eligible papers", color: "var(--chart-1)" },
              }}
              className="aspect-auto h-32 w-full max-w-xl"
            >
              <BarChart data={history.years} accessibilityLayer>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="year" tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} width={30} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="papers" fill="var(--color-papers)" radius={2} />
              </BarChart>
            </ChartContainer>
          )}
          <ul className="divide-y">
            {history.years.map((year) => (
              <li key={year.year} className="py-2">
                <details>
                  <summary className="cursor-pointer text-sm">
                    {year.year} · {year.papers} papers · {year.questions}{" "}
                    questions · {year.offered_marks} offered marks
                  </summary>
                  <Message>{year.unallocated_marks} unallocated marks</Message>
                  <ul className="pl-4 text-sm">
                    {year.topics.map((topic) => (
                      <li key={topic.topic_id}>
                        {topics.get(topic.topic_id)} · {topic.question_count}{" "}
                        questions · {topic.offered_marks} offered marks
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </ExamSection>
      )}
      {history.frequency_papers > 0 && (
        <ExamSection title="Question patterns">
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              ["Question types", history.question_types],
              ["Theory and numerical", history.modalities],
            ].map(([title, rows]) => (
              <div key={String(title)}>
                <h3 className="text-sm font-medium">{String(title)}</h3>
                <dl className="divide-y">
                  {Object.entries(rows).map(([key, count]) => (
                    <div
                      key={key}
                      className="flex justify-between py-1 text-sm"
                    >
                      <dt>{humanize(key)}</dt>
                      <dd>{count}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </ExamSection>
      )}
      {history.co_occurrence.length > 0 && (
        <ExamSection title="Common topic combinations">
          <ul className="divide-y">
            {history.co_occurrence.map(([first, second, count]) => (
              <li key={first + second} className="py-1.5 text-sm">
                {topics.get(first)} + {topics.get(second)} · {count}{" "}
                co-occurrences
              </li>
            ))}
          </ul>
        </ExamSection>
      )}
      <ExamSection title="Recurring question families">
        {recurring.length ? (
          <ul className="divide-y rounded-md border">
            {recurring.map((family) => (
              <li key={family.id}>
                <Link
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-muted"
                  to={examPath(course, "questions", {
                    analysis: id,
                    family_id: family.id,
                  })}
                >
                  <span className="min-w-0 font-medium wrap-anywhere">
                    {family.title}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {family.appearances} papers ·{" "}
                    {
                      family.members.filter(
                        (member) => member.relation === "method_variant",
                      ).length
                    }{" "}
                    method variants
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Message>No recurring families in eligible evidence.</Message>
        )}
      </ExamSection>
    </div>
  );
}

function ruleLabel(rule: Paper["rule"]) {
  const mode =
    rule.mode === "unknown"
      ? "Selection rule unresolved"
      : rule.mode === "all"
        ? "Answer all"
        : `Choose ${rule.required ?? "an unresolved number"}`;
  return (
    mode +
    (rule.compulsory.length
      ? ` · Compulsory: ${rule.compulsory.join(", ")}`
      : "")
  );
}

function Structure({
  course,
  analysis,
}: {
  course: string;
  analysis: AnalysisResult;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-semibold">Examination structure</h2>
        <Message>
          {analysis.history.structure_inference ??
            "There is insufficient evidence for a historical structure inference."}
        </Message>
      </div>
      {analysis.history.structures.length > 0 && (
        <ExamSection title="Historically observed structures">
          <ul className="divide-y">
            {analysis.history.structures.map((row, i) => (
              <li key={i} className="flex flex-col gap-2 py-2">
                <p className="text-sm">
                  {row.description} · {row.paper_ids.length} papers
                </p>
                <SourceEvidence course={course} sources={row.sources} />
              </li>
            ))}
          </ul>
        </ExamSection>
      )}
      <ExamSection
        title="Paper instructions and eligibility"
        action={
          <ActionLink to={examPath(course, "practice")}>
            Open exam blueprint
          </ActionLink>
        }
      >
        {!analysis.papers.length && (
          <Message>No historical papers are available.</Message>
        )}
        <ul className="divide-y rounded-md border empty:hidden">
          {analysis.papers.map((paper) => (
            <li key={paper.id} className="px-3">
              <details>
                <summary className={disclosureClass}>
                  {[
                    paper.year,
                    paper.session,
                    paper.course_name ?? paper.course_code,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Undated examination paper"}
                </summary>
                <div className="flex flex-col gap-2 pb-3">
                  <Message>
                    {paper.duration_minutes === null
                      ? "Duration unknown"
                      : `${paper.duration_minutes} min`}{" "}
                    ·{" "}
                    {paper.total_marks === null
                      ? "Total marks unknown"
                      : `${paper.total_marks} marks`}{" "}
                    ·{" "}
                    {paper.duplicate_of
                      ? "Duplicate paper"
                      : paper.complete
                        ? "Complete"
                        : "Incomplete evidence"}
                  </Message>
                  <p className="text-sm">{ruleLabel(paper.rule)}</p>
                  {paper.sections.map((section) => (
                    <p key={section.id} className="text-sm">
                      {section.title} · {ruleLabel(section.rule)}
                    </p>
                  ))}
                  <Message>
                    Included in{" "}
                    {[
                      [paper.frequency_eligible, "frequency"],
                      [paper.marks_eligible, "offered marks"],
                      [paper.required_eligible, "required marks"],
                    ]
                      .filter(([eligible]) => eligible)
                      .map(([, label]) => label)
                      .join(", ") || "no historical aggregates"}
                  </Message>
                  <SourceEvidence
                    course={course}
                    sources={[
                      ...paper.instructions,
                      ...Object.values(paper.fields),
                      ...paper.sections.map((section) => section.source),
                    ]}
                    label="Paper evidence"
                  />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </ExamSection>
    </div>
  );
}
