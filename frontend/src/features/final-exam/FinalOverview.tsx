import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Course, CourseDocument } from "@/api/courses";
import { requestAnalysis, type AnalysisResult } from "@/api/exams";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { CourseMaterials } from "@/features/courses/CourseMaterials";
import { DocumentStatus } from "@/features/documents/DocumentStatus";
import { roleOptions, roles } from "@/features/documents/document-model";
import { documentsQuery } from "@/features/documents/queries";
import { AnalysisPicker, AnalysisState } from "./AnalysisState";
import {
  ActionLink,
  ExamHeader,
  ExamLoading,
  ExamSection,
  Message,
  Pick,
  disclosureClass,
} from "./ExamUi";
import { dateLabel, examPath, humanize, minutesLabel } from "./paths";
import {
  running,
  roadmapQuery,
  roadmapsQuery,
  runQuery,
  runsQuery,
} from "./queries";
import { SourceEvidence } from "./SourceEvidence";
import { useAnalysis } from "./useAnalysis";

export function FinalOverview({ course }: { course: Course }) {
  const [params] = useSearchParams();
  const model = useAnalysis(course.id);
  const documents = useQuery(documentsQuery(course.id));
  const ready = model.result.data;
  const setup = params.get("view") === "materials" || !ready;
  return (
    <div className="flex max-w-6xl flex-col gap-4 px-4 py-5 sm:px-6">
      <ExamHeader title="Final Exam Preparation" meta={course.name}>
        <ActionLink to={examPath(course.id, "documents")}>
          Manage documents
        </ActionLink>
        {ready && (
          <ActionLink
            to={examPath(course.id, "final", {
              analysis: model.id,
              view: setup ? undefined : "materials",
            })}
          >
            {setup ? "Preparation overview" : "Materials and analyses"}
          </ActionLink>
        )}
      </ExamHeader>
      <AnalysisPicker model={model} />
      {ready && !setup && (
        <PreparationOverview
          course={course.id}
          analysis={ready}
          id={model.id}
        />
      )}
      {setup && (
        <>
          {model.id && !ready && (
            <AnalysisState course={course.id} model={model} />
          )}
          {model.runs.isError && !model.id && (
            <RequestError
              message={model.runs.error.message}
              retry={() => void model.runs.refetch()}
            />
          )}
          {documents.isPending && (
            <ExamLoading label="Loading course materials" />
          )}
          {documents.isError && (
            <RequestError
              message={documents.error.message}
              retry={() => void documents.refetch()}
            />
          )}
          {documents.data && (
            <MaterialSetup
              course={course}
              documents={documents.data}
              active={
                model.runs.data?.find(running)?.status ?? model.run.data?.status
              }
            />
          )}
        </>
      )}
    </div>
  );
}

function MaterialSetup({
  course,
  documents,
  active,
}: {
  course: Course;
  documents: CourseDocument[];
  active?: string;
}) {
  const syllabuses = documents.filter(
    (doc) =>
      doc.role === "syllabus" && ["ready", "needs_ocr"].includes(doc.status),
  );
  const [selected, setSelected] = useState("");
  const syllabus = syllabuses.some((doc) => doc.id === selected)
    ? selected
    : (syllabuses[0]?.id ?? "");
  const navigate = useNavigate();
  const client = useQueryClient();
  const start = useMutation({
    mutationFn: () => requestAnalysis(course.id, syllabus, {}),
    onSuccess: (run) => {
      client.setQueryData(runQuery(course.id, run.id).queryKey, run);
      void client.invalidateQueries({
        queryKey: runsQuery(course.id).queryKey,
      });
    },
  });
  const processing = active === "queued" || active === "processing";
  const missingLectures = !documents.some(
    (doc) =>
      ["lecture", "supporting_material"].includes(doc.role) &&
      doc.status === "ready",
  );
  const missingPapers = !documents.some(
    (doc) =>
      doc.role === "past_paper" && ["ready", "needs_ocr"].includes(doc.status),
  );
  return (
    <>
      <ExamSection title="Examination analysis">
        {!syllabuses.length ? (
          <div className="flex flex-col items-start gap-2">
            <Message>
              Add a current syllabus and wait for document extraction.
            </Message>
            <ActionLink primary to={examPath(course.id, "documents")}>
              Upload materials
            </ActionLink>
          </div>
        ) : (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!start.isPending && !processing && syllabus)
                start.mutate(undefined, {
                  onSuccess: (run) =>
                    void navigate(
                      examPath(course.id, "intelligence", { analysis: run.id }),
                    ),
                });
            }}
          >
            <div className="w-full max-w-sm">
              <Pick
                label="Current syllabus"
                value={syllabus}
                onChange={(event) => setSelected(event.target.value)}
              >
                {syllabuses.map((doc) => (
                  <option value={doc.id} key={doc.id}>
                    {doc.filename}
                    {doc.status === "needs_ocr" ? " · Needs OCR" : ""}
                  </option>
                ))}
              </Pick>
            </div>
            <Button type="submit" disabled={start.isPending || processing}>
              {start.isPending ? (
                <>
                  <Spinner aria-hidden="true" /> Starting analysis…
                </>
              ) : (
                "Analyze course"
              )}
            </Button>
          </form>
        )}
        {missingLectures && (
          <Message>
            Lecture or supporting materials are missing or still being
            extracted. Coverage may be incomplete.
          </Message>
        )}
        {missingPapers && (
          <Message>
            Past papers are optional. Historical statistics require usable
            examination papers.
          </Message>
        )}
        {start.isError && <Message error>{start.error.message}</Message>}
      </ExamSection>
      <ExamSection title="Available study materials">
        <CourseMaterials course={course} documents={documents} />
        {documents.length > 0 && (
          <details className="border-b">
            <summary className={disclosureClass}>
              Inspect document readiness
            </summary>
            {roleOptions.map((role) => {
              const matching = documents.filter((doc) => doc.role === role);
              return (
                matching.length > 0 && (
                  <div key={role} className="border-t py-2">
                    <h3 className="text-xs font-medium text-muted-foreground">
                      {roles[role]}
                    </h3>
                    <ul className="divide-y">
                      {matching.map((doc) => (
                        <li key={doc.id} className="py-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <Link
                              className="text-sm font-medium wrap-anywhere hover:underline"
                              to={examPath(course.id, "documents", {
                                document: doc.id,
                              })}
                            >
                              {doc.filename}
                            </Link>
                            <DocumentStatus status={doc.status} />
                          </div>
                          {doc.error && <Message>{doc.error}</Message>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              );
            })}
          </details>
        )}
      </ExamSection>
    </>
  );
}

function PreparationOverview({
  course,
  id,
  analysis,
}: {
  course: string;
  id: string;
  analysis: AnalysisResult;
}) {
  const revisions = useQuery(roadmapsQuery(course));
  const revision = revisions.data?.[0];
  const roadmap = useQuery({
    ...roadmapQuery(course, revision?.id ?? ""),
    enabled: Boolean(revision),
  });
  const view = roadmap.data;
  const schedule = view?.revision.schedule;
  const day = schedule?.days.find((item) => item.date === view?.today);
  const progress = new Map(
    view?.task_progress.map((item) => [item.task.id, item.status]),
  );
  const today = day?.tasks.filter(
    (task) => progress.get(task.id) !== "completed",
  );
  const upcoming =
    schedule?.days
      .flatMap((item) =>
        item.tasks.filter(
          (task) =>
            item.date >= (view?.today ?? "") &&
            !progress.has(task.id) &&
            [
              "practice",
              "revision",
              "final_revision",
              "mock_exam",
              "mock_review",
            ].includes(task.kind),
        ),
      )
      .slice(0, 4) ?? [];
  const ranked = [...analysis.topic_assessments]
    .sort((a, b) => b.preparation_priority - a.preparation_priority)
    .slice(0, 5);
  const important = analysis.notices.filter(
    (notice) => notice.target || notice.sources.length,
  ).length;
  const adjustment = revision?.analysis_id !== id && Boolean(revision);
  const exams = examPath(course, "intelligence", { analysis: id });
  const study = examPath(course, "roadmap", { analysis: id });
  const next =
    !view && important
      ? {
          title: "Review flagged evidence",
          path: examPath(course, "intelligence", {
            analysis: id,
            view: "review",
          }),
        }
      : !view
        ? { title: "Generate study roadmap", path: study }
        : adjustment
          ? {
              title: "Replan with this analysis",
              path: examPath(course, "roadmap", {
                analysis: id,
                view: "progress",
              }),
            }
          : today?.length
            ? {
                title: "Continue today's study",
                path: examPath(course, "roadmap", {
                  view: "daily",
                  date: view.today,
                }),
              }
            : view.overview.weak_topic_ids.length
              ? {
                  title: "Review weak topics",
                  path: examPath(course, "roadmap", { view: "progress" }),
                }
              : {
                  title: "Start exam practice",
                  path: examPath(course, "practice", { analysis: id }),
                };
  const coverage = Object.entries(
    analysis.topic_assessments.reduce<Record<string, number>>(
      (totals, item) => {
        totals[item.coverage] = (totals[item.coverage] ?? 0) + 1;
        return totals;
      },
      {},
    ),
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="flex flex-col gap-1">
          <p className="font-medium">
            {view ? "Study roadmap ready" : "Examination analysis ready"}
          </p>
          <Message>
            {analysis.syllabus_title} · {analysis.topics.length} syllabus topics
            {analysis.notices.length
              ? ` · ${analysis.notices.length} evidence notices`
              : ""}
          </Message>
        </div>
        {!revisions.isPending && !roadmap.isFetching && (
          <ActionLink primary to={next.path}>
            {next.title}
          </ActionLink>
        )}
      </div>
      {revisions.isError && (
        <RequestError
          message={revisions.error.message}
          retry={() => void revisions.refetch()}
        />
      )}
      {roadmap.isError && (
        <RequestError
          message={roadmap.error.message}
          retry={() => void roadmap.refetch()}
        />
      )}
      {view && (
        <ExamSection
          title="Preparation progress"
          action={<ActionLink to={study}>Open roadmap</ActionLink>}
        >
          <p className="text-sm">
            Exam {dateLabel(view.revision.settings.exam_date)} ·{" "}
            {Math.max(
              0,
              Math.round(
                (Date.parse(view.revision.settings.exam_date) -
                  Date.parse(view.today)) /
                  86400000,
              ),
            )}{" "}
            days remaining
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground tabular-nums">
            <li>
              {minutesLabel(view.overview.remaining_minutes)} available for
              study
            </li>
            <li>
              {view.overview.completed_tasks}/{view.overview.total_tasks} tasks
              complete
            </li>
            <li>
              {view.overview.attempted_questions} unique questions attempted ·{" "}
              {view.overview.scheduled_questions} questions planned
            </li>
          </ul>
          {today?.length ? (
            <ul className="divide-y rounded-md border">
              {today.map((task) => (
                <li key={task.id}>
                  <Link
                    className="flex flex-wrap justify-between gap-2 px-3 py-2 text-sm hover:bg-muted"
                    to={examPath(course, "roadmap", {
                      view: "daily",
                      date: view.today,
                      task: task.id,
                    })}
                  >
                    <span>{task.title}</span>
                    <span className="text-muted-foreground">
                      {task.minutes} min
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Message>No remaining tasks scheduled today.</Message>
          )}
          {upcoming.length > 0 && (
            <details>
              <summary className={disclosureClass}>
                Upcoming revision and practice
              </summary>
              <ul className="divide-y">
                {upcoming.map((task) => (
                  <li key={task.id}>
                    <Link
                      className="block py-2 text-sm hover:underline"
                      to={examPath(course, "roadmap", {
                        view: "daily",
                        date: task.date,
                        task: task.id,
                      })}
                    >
                      {dateLabel(task.date)} · {task.title} · {task.minutes} min
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </ExamSection>
      )}
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        <ExamSection
          title="High-priority topics"
          action={
            <ActionLink
              to={examPath(course, "intelligence", {
                analysis: id,
                view: "priorities",
              })}
            >
              View priorities
            </ActionLink>
          }
        >
          <ul className="divide-y rounded-md border">
            {ranked.map((row) => (
              <li
                key={row.topic_id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <span className="wrap-anywhere">
                  {
                    analysis.topics.find((topic) => topic.id === row.topic_id)
                      ?.title
                  }
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {row.preparation_priority} / 100
                </span>
              </li>
            ))}
          </ul>
        </ExamSection>
        <ExamSection
          title="Syllabus coverage"
          action={<ActionLink to={exams}>Inspect coverage</ActionLink>}
        >
          <ul className="divide-y rounded-md border">
            {coverage.map(([status, count]) => (
              <li
                key={status}
                className="flex justify-between px-3 py-2 text-sm"
              >
                <span>{humanize(status)}</span>
                <span className="text-muted-foreground tabular-nums">
                  {count} {count === 1 ? "topic" : "topics"}
                </span>
              </li>
            ))}
          </ul>
        </ExamSection>
      </div>
      {(analysis.insight || analysis.history.structure_inference) && (
        <ExamSection title="Examination insights">
          {analysis.history.structure_inference && (
            <Message>{analysis.history.structure_inference}</Message>
          )}
          {analysis.insight && (
            <>
              <p className="text-sm">{analysis.insight.text}</p>
              <SourceEvidence
                course={course}
                sources={analysis.insight.sources}
              />
            </>
          )}
        </ExamSection>
      )}
    </>
  );
}
