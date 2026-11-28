import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import {
  getQuestionBank,
  questionKinds,
  type AnalysisResult,
  type Question,
} from "@/api/exams";
import { MathText } from "@/components/shared/MathText";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AnalysisPicker,
  AnalysisState,
} from "@/features/final-exam/AnalysisState";
import {
  ActionLink,
  ExamHeader,
  ExamLoading,
  Message,
  Pick,
  TextField,
  disclosureClass,
  gridFields,
} from "@/features/final-exam/ExamUi";
import { examPath, humanize } from "@/features/final-exam/paths";
import { roadmapQuery, roadmapsQuery } from "@/features/final-exam/queries";
import { SourceEvidence } from "@/features/final-exam/SourceEvidence";
import { useAnalysis } from "@/features/final-exam/useAnalysis";
import { PracticeOutcome } from "./PracticeOutcome";
import { useCorrection } from "@/features/final-exam/useCorrection";

const filters = [
  "search",
  "year",
  "session",
  "topic_id",
  "kind",
  "min_marks",
  "max_marks",
  "recurring",
  "family_id",
  "relevance",
  "min_priority",
  "sort",
] as const;
const sorts = {
  newest: "Newest first",
  oldest: "Oldest first",
  session: "Session",
  topic: "Topic",
  kind: "Question type",
  marks: "Marks",
  recurrence: "Recurrence",
  family: "Question family",
  relevance: "Syllabus relevance",
  priority: "Exam priority",
};
const pageSize = 25;

export function QuestionBank({ course }: { course: string }) {
  const model = useAnalysis(course);
  return (
    <>
      <ExamHeader
        title="Question Bank"
        meta={model.result.data?.syllabus_title}
      >
        <ActionLink
          to={examPath(course, "intelligence", {
            analysis: model.id,
            view: "patterns",
          })}
        >
          Exam patterns
        </ActionLink>
      </ExamHeader>
      <AnalysisPicker model={model} />
      {model.result.data ? (
        <Bank
          course={course}
          analysisId={model.id}
          analysis={model.result.data}
        />
      ) : (
        <AnalysisState course={course} model={model} />
      )}
    </>
  );
}

function Bank({
  course,
  analysisId,
  analysis,
}: {
  course: string;
  analysisId: string;
  analysis: AnalysisResult;
}) {
  const [params, setParams] = useSearchParams();
  const current = new URLSearchParams();
  const offset = Math.max(0, Math.floor(Number(params.get("offset")) || 0));
  for (const key of filters) {
    const value = params.get(key);
    if (value) current.set(key, value);
  }
  const filterKey = current.toString();
  current.set("offset", String(offset));
  current.set("limit", String(pageSize));
  const bank = useQuery({
    queryKey: ["exams", course, "bank", analysisId, current.toString()],
    queryFn: () => getQuestionBank(course, analysisId, current),
    staleTime: Infinity,
  });
  const question = analysis.questions.find(
    (item) => item.id === params.get("question"),
  );
  const years = [
    ...new Set(
      analysis.papers.flatMap((item) =>
        item.year === null ? [] : [item.year],
      ),
    ),
  ].sort((a, b) => b - a);
  const sessions = [
    ...new Set(
      analysis.papers.flatMap((item) => (item.session ? [item.session] : [])),
    ),
  ].sort();
  const papers = new Map(analysis.papers.map((paper) => [paper.id, paper]));
  const topics = new Map(
    analysis.topics.map((topic) => [topic.id, topic.title]),
  );
  const active = filters.filter(
    (key) => key !== "sort" && key !== "search" && params.get(key),
  );
  function detail(id?: string) {
    const next = new URLSearchParams(params);
    if (id) next.set("question", id);
    else next.delete("question");
    setParams(next);
  }
  function page(nextOffset: number) {
    const next = new URLSearchParams(params);
    next.set("offset", String(nextOffset));
    setParams(next);
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <form
        key={filterKey}
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const next = new URLSearchParams({ analysis: analysisId });
          for (const key of filters) {
            const value = String(data.get(key) ?? "").trim();
            if (value) next.set(key, value);
          }
          setParams(next);
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-36 flex-1">
            <TextField
              label="Search questions"
              name="search"
              defaultValue={params.get("search") ?? ""}
              type="search"
              maxLength={200}
              placeholder="Question text, topic or label"
            />
          </div>
          <div className="min-w-32">
            <Pick
              label="Sort by"
              name="sort"
              defaultValue={params.get("sort") ?? "newest"}
            >
              {Object.entries(sorts).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Pick>
          </div>
          <Button type="submit">Apply filters</Button>
          {filterKey && (
            <Button
              variant="ghost"
              type="button"
              onClick={() => setParams({ analysis: analysisId })}
            >
              Reset filters
            </Button>
          )}
        </div>
        <details open={active.length > 0} className="border-b">
          <summary className={disclosureClass}>
            More filters{active.length > 0 && ` · ${active.length} active`}
          </summary>
          <div className={gridFields + " pb-3"}>
            <Pick
              label="Year"
              name="year"
              defaultValue={params.get("year") ?? ""}
            >
              <option value="">All years</option>
              {years.map((year) => (
                <option key={year}>{year}</option>
              ))}
            </Pick>
            <Pick
              label="Session"
              name="session"
              defaultValue={params.get("session") ?? ""}
            >
              <option value="">All sessions</option>
              {sessions.map((session) => (
                <option key={session}>{session}</option>
              ))}
            </Pick>
            <Pick
              label="Topic or subtopic"
              name="topic_id"
              defaultValue={params.get("topic_id") ?? ""}
            >
              <option value="">All topics</option>
              {analysis.topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.parent_id ? `${topics.get(topic.parent_id)} › ` : ""}
                  {topic.title}
                </option>
              ))}
            </Pick>
            <Pick
              label="Question type"
              name="kind"
              defaultValue={params.get("kind") ?? ""}
            >
              <option value="">All types</option>
              {Object.entries(questionKinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Pick>
            <Pick
              label="Recurrence"
              name="recurring"
              defaultValue={params.get("recurring") ?? ""}
            >
              <option value="">Any recurrence</option>
              <option value="true">Recurring</option>
              <option value="false">Non-recurring</option>
            </Pick>
            <Pick
              label="Question family"
              name="family_id"
              defaultValue={params.get("family_id") ?? ""}
            >
              <option value="">All families</option>
              {analysis.families.map((family) => (
                <option key={family.id} value={family.id}>
                  {family.title}
                </option>
              ))}
            </Pick>
            <Pick
              label="Syllabus relevance"
              name="relevance"
              defaultValue={params.get("relevance") ?? ""}
            >
              <option value="">Any relevance</option>
              <option value="current">Current</option>
              <option value="outside">Outside</option>
              <option value="uncertain">Uncertain</option>
            </Pick>
            <TextField
              label="Minimum marks"
              name="min_marks"
              type="number"
              step="any"
              min={0}
              max={10000}
              defaultValue={params.get("min_marks") ?? ""}
            />
            <TextField
              label="Maximum marks"
              name="max_marks"
              type="number"
              step="any"
              min={0}
              max={10000}
              defaultValue={params.get("max_marks") ?? ""}
            />
            <TextField
              label="Minimum exam priority"
              name="min_priority"
              type="number"
              step="any"
              min={0}
              max={100}
              defaultValue={params.get("min_priority") ?? ""}
            />
          </div>
        </details>
      </form>
      {bank.isPending && <ExamLoading label="Loading questions" />}
      {bank.isError && (
        <RequestError
          message={bank.error.message}
          retry={() => void bank.refetch()}
        />
      )}
      {bank.data && (
        <>
          <p
            role="status"
            className="text-xs text-muted-foreground tabular-nums"
          >
            {bank.data.items.length
              ? `${offset + 1}–${offset + bank.data.items.length} of ${bank.data.total} questions`
              : `${bank.data.total} questions`}
          </p>
          {!bank.data.total && (
            <Message>
              {analysis.questions.length
                ? "No questions match these filters. Clear them to broaden your search."
                : "No historical questions were extracted for this analysis."}
            </Message>
          )}
          {bank.data.items.length > 0 && (
            <div className="rounded-md border">
              <Table aria-label="Historical questions">
                <TableHeader>
                  <TableRow>
                    <TableHead>Question</TableHead>
                    <TableHead className="hidden md:table-cell">
                      Topic
                    </TableHead>
                    <TableHead className="hidden sm:table-cell">Type</TableHead>
                    <TableHead>Marks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bank.data.items.map((item) => {
                    const paper = papers.get(item.paper_id);
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="min-w-0 whitespace-normal">
                          <button
                            type="button"
                            className="block w-full text-left hover:underline"
                            onClick={() => detail(item.id)}
                          >
                            <span className="block text-xs text-muted-foreground">
                              Question {item.label} · {paper?.year ?? "Undated"}
                              {paper?.session ? ` · ${paper.session}` : ""}
                            </span>
                            <span className="line-clamp-2 font-medium wrap-anywhere">
                              <MathText text={item.text} />
                            </span>
                          </button>
                        </TableCell>
                        <TableCell className="hidden max-w-48 wrap-anywhere whitespace-normal md:table-cell">
                          {item.topic_ids
                            .map((id) => topics.get(id))
                            .join(", ") || "Unmapped"}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          {questionKinds[item.kind]}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {item.marks ?? "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          {(offset > 0 || bank.data.total > pageSize) && (
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!offset}
                onClick={() => page(Math.max(0, offset - pageSize))}
              >
                <ArrowLeft /> Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={offset + pageSize >= bank.data.total}
                onClick={() => page(offset + pageSize)}
              >
                Next <ArrowRight />
              </Button>
            </div>
          )}
        </>
      )}
      <Sheet
        open={Boolean(question)}
        onOpenChange={(open) => {
          if (!open) detail();
        }}
      >
        <SheetContent className="w-full gap-0 sm:max-w-2xl">
          <SheetHeader className="border-b pr-10">
            <SheetTitle>Question {question?.label}</SheetTitle>
            <SheetDescription>
              Historical question ·{" "}
              {question
                ? (papers.get(question.paper_id)?.year ?? "Undated")
                : ""}
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {question && (
              <QuestionDetail
                key={question.id}
                course={course}
                id={analysisId}
                analysis={analysis}
                question={question}
                onRelated={detail}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
      {params.get("question") && !question && (
        <Message error>
          This question is unavailable in the selected analysis.
        </Message>
      )}
    </div>
  );
}

import { QuestionCorrection } from "@/features/final-exam/EvidenceCorrections";

function QuestionDetail({
  course,
  id,
  analysis,
  question,
  onRelated,
}: {
  course: string;
  id: string;
  analysis: AnalysisResult;
  question: Question;
  onRelated: (id: string) => void;
}) {
  const paper = analysis.papers.find((item) => item.id === question.paper_id);
  const family = analysis.families.find(
    (item) => item.id === question.family_id,
  );
  const edit = useCorrection(course, id);
  const revisions = useQuery(roadmapsQuery(course));
  const revision = revisions.data?.find((item) => item.analysis_id === id);
  const roadmap = useQuery({
    ...roadmapQuery(course, revision?.id ?? ""),
    enabled: Boolean(revision),
  });
  const topics = question.topic_ids
    .map((topicId) => analysis.topics.find((topic) => topic.id === topicId))
    .filter((item) => item !== undefined);
  const subparts = analysis.questions.filter(
    (item) => item.parent_id === question.id,
  );
  return (
    <article className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{paper?.session ?? "Session unspecified"}</span>
        <span>
          {question.marks === null
            ? "Marks unspecified"
            : `${question.marks} marks`}
        </span>
        <span>
          {questionKinds[question.kind]}
          {question.kind !== question.modality &&
          question.modality !== "unknown"
            ? ` · ${humanize(question.modality)}`
            : ""}
        </span>
        <span>
          {question.compulsory === null
            ? "Selection unresolved"
            : question.compulsory
              ? "Compulsory"
              : "Optional"}
        </span>
      </div>
      <div className="text-base leading-relaxed wrap-anywhere whitespace-pre-wrap">
        <MathText text={question.text} />
      </div>
      <SourceEvidence
        course={course}
        sources={question.sources}
        label="Original question"
      />
      <SourceEvidence
        course={course}
        sources={question.visual_sources}
        label="Figure or table"
      />
      {question.parent_id && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            if (question.parent_id) onRelated(question.parent_id);
          }}
        >
          Open parent question
        </Button>
      )}
      {subparts.length > 0 && (
        <ul className="divide-y border-y">
          {subparts.map((part) => (
            <li key={part.id} className="py-2">
              <button
                className="text-sm font-medium hover:underline"
                onClick={() => onRelated(part.id)}
              >
                Subpart {part.label}
                {part.marks === null ? "" : ` · ${part.marks} marks`}
              </button>
              <p className="text-sm wrap-anywhere whitespace-pre-wrap">
                <MathText text={part.text} />
              </p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">Topic mapping</h3>
        <Message>
          {humanize(question.relevance)} · {humanize(question.mapping_method)}
        </Message>
        <ul className="flex flex-wrap gap-2">
          {topics.map((topic) => (
            <li key={topic.id}>
              <Link
                className="text-sm underline underline-offset-2"
                to={examPath(course, "questions", {
                  analysis: id,
                  topic_id: topic.id,
                })}
              >
                {topic.title}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {family && (
        <details className="border-t">
          <summary className={disclosureClass}>
            {family.title} · {family.appearances} appearances
          </summary>
          <ul className="divide-y">
            {family.members
              .filter((member) => member.question_id !== question.id)
              .map((member) => {
                const related = analysis.questions.find(
                  (item) => item.id === member.question_id,
                );
                return (
                  related && (
                    <li key={member.question_id}>
                      <button
                        type="button"
                        className="w-full py-2 text-left text-sm hover:underline"
                        onClick={() => onRelated(related.id)}
                      >
                        {papersYear(analysis, related)} · Question{" "}
                        {related.label} · {humanize(member.relation)}
                      </button>
                    </li>
                  )
                );
              })}
          </ul>
          <ActionLink
            to={examPath(course, "practice", {
              analysis: id,
              kind: "family",
              family: family.id,
              view: "practice",
            })}
          >
            Practice this family
          </ActionLink>
        </details>
      )}
      <QuestionCorrection
        course={course}
        question={question}
        topics={analysis.topics}
        edit={edit}
      />
      {roadmap.data ? (
        <PracticeOutcome
          course={course}
          roadmap={roadmap.data}
          question={question.id}
        />
      ) : (
        revisions.isSuccess &&
        !revision && (
          <div>
            <ActionLink to={examPath(course, "roadmap", { analysis: id })}>
              Open roadmap to track practice
            </ActionLink>
          </div>
        )
      )}
    </article>
  );
}

function papersYear(analysis: AnalysisResult, question: Question) {
  return (
    analysis.papers.find((paper) => paper.id === question.paper_id)?.year ??
    "Undated"
  );
}
