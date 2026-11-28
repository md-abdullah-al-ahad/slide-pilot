import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import {
  saveRoadmap,
  exportUrl,
  saveTask,
  saveTopic,
  type Roadmap,
  type TaskStatus,
  type CreateRoadmap,
} from "@/api/preparation";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AnalysisPicker,
  AnalysisState,
} from "@/features/final-exam/AnalysisState";
import {
  ActionLink,
  ExamHeader,
  ExamLoading,
  ExamSection,
  Message,
  Pick,
  disclosureClass,
} from "@/features/final-exam/ExamUi";
import {
  dateLabel,
  examPath,
  humanize,
  minutesLabel,
} from "@/features/final-exam/paths";
import { roadmapQuery, roadmapsQuery } from "@/features/final-exam/queries";
import { SourceEvidence } from "@/features/final-exam/SourceEvidence";
import { useAnalysis } from "@/features/final-exam/useAnalysis";
import { RoadmapForm } from "./RoadmapForm";
import { DailyPlan, MasterRoadmap, ProgressView } from "./RoadmapViews";

export type ProgressChange =
  | { task: string; status: TaskStatus; minutes?: number }
  | { topic: string; changes: Parameters<typeof saveTopic>[3] };

function Exports({ course, id }: { course: string; id: string }) {
  const options = {
    markdown: "Markdown",
    json: "JSON",
    ics: "Calendar (.ics)",
  } as const;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Download data-icon="inline-start" /> Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {Object.entries(options).map(([key, label]) => (
          <DropdownMenuItem key={key} asChild>
            <a
              href={exportUrl(course, id, key as keyof typeof options)}
              download
            >
              {label}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RoadmapWorkspace({ course }: { course: string }) {
  const [params, setParams] = useSearchParams();
  const model = useAnalysis(course);
  const revisions = useQuery(roadmapsQuery(course));
  const newest = revisions.data?.[0];
  const id = params.get("revision") ?? newest?.id ?? "";
  const roadmap = useQuery({
    ...roadmapQuery(course, id),
    enabled: Boolean(id),
  });
  const navigate = useNavigate();
  const client = useQueryClient();
  const route = (revision: string) =>
    examPath(course, "roadmap", {
      analysis: params.get("analysis") ?? undefined,
      revision,
      view: "progress",
    });
  const save = useMutation({
    mutationFn: (data: CreateRoadmap) => saveRoadmap(course, data),
    onError: () => {
      void revisions.refetch();
    },
    onSuccess: (next) => {
      client.setQueryData(
        roadmapQuery(course, next.revision.id).queryKey,
        next,
      );
      void client.invalidateQueries({
        queryKey: roadmapsQuery(course).queryKey,
      });
    },
  });
  const submit = (input: CreateRoadmap) =>
    save.mutate(input, {
      onSuccess: (next) => {
        void navigate(
          examPath(course, "roadmap", {
            analysis: next.revision.analysis_id,
            revision: next.revision.id,
            view: next.revision.number > 1 ? "progress" : "master",
          }),
        );
      },
    });
  const progress = useMutation({
    onError: () => {
      void revisions.refetch();
    },
    mutationFn: (change: ProgressChange) =>
      "task" in change
        ? saveTask(course, id, change.task, change.status, change.minutes)
        : saveTopic(course, id, change.topic, change.changes),
    onSuccess: async (next) => {
      const key = roadmapQuery(course, id).queryKey;
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, next);
      void client.invalidateQueries({
        queryKey: ["roadmaps", course, "revision"],
      });
    },
  });
  const view = params.get("view") ?? "master";
  const current = roadmap.data;
  const displayedRevision = current?.revision.id;
  const historical = newest?.id !== displayedRevision && Boolean(newest);
  const pending = save.isPending || progress.isPending;
  const update = (change: ProgressChange) => {
    if (!pending && !historical) progress.mutate(change);
  };

  return (
    <>
      <ExamHeader
        title="Study Roadmap"
        meta={
          current
            ? `Revision ${current.revision.number} · Exam ${dateLabel(current.revision.settings.exam_date)}`
            : model.result.data?.syllabus_title
        }
      >
        {current && <Exports course={course} id={current.revision.id} />}
        <ActionLink to={examPath(course, "final", { analysis: model.id })}>
          Final Exam overview
        </ActionLink>
      </ExamHeader>
      {revisions.isError && (
        <RequestError
          message={revisions.error.message}
          retry={() => void revisions.refetch()}
        />
      )}
      {revisions.isPending && !id && (
        <ExamLoading label="Loading roadmap revisions" />
      )}
      {id && roadmap.isPending && <ExamLoading label="Loading study roadmap" />}
      {roadmap.isError && (
        <RequestError
          message={roadmap.error.message}
          retry={() => void roadmap.refetch()}
        />
      )}
      {id && (revisions.data?.length ?? 0) > 1 && (
        <div className="max-w-64">
          <Pick
            label="Roadmap revision"
            value={id}
            onChange={(event) => {
              progress.reset();
              save.reset();
              void navigate(route(event.target.value));
            }}
          >
            {!revisions.data?.some((item) => item.id === id) && (
              <option value={id}>Linked revision</option>
            )}
            {revisions.data?.map((item) => (
              <option value={item.id} key={item.id}>
                Revision {item.number} · {dateLabel(item.created_at)}
              </option>
            ))}
          </Pick>
        </div>
      )}
      {!id && revisions.isSuccess && (
        <>
          <AnalysisPicker model={model} />
          {model.result.data ? (
            <ExamSection title="Configure study roadmap">
              <RoadmapForm
                key={model.id}
                analysisId={model.id}
                analysis={model.result.data}
                pending={save.isPending}
                error={save.error?.message}
                onSave={submit}
              />
            </ExamSection>
          ) : (
            <AnalysisState course={course} model={model} />
          )}
        </>
      )}
      {current && (
        <>
          {historical && (
            <div className="flex flex-wrap items-center gap-3">
              <Message>
                Earlier revision. Open the latest revision to save study
                progress or replan.
              </Message>
              <ActionLink to={route(newest!.id)}>
                Open latest revision
              </ActionLink>
            </div>
          )}
          {view !== "daily" && (
            <RoadmapSummary roadmap={current} course={course} />
          )}
          {progress.isError && (
            <RequestError
              message={progress.error.message}
              retry={() => {
                if (progress.variables) update(progress.variables);
              }}
            />
          )}
          {progress.isSuccess && (
            <p role="status" className="text-xs text-muted-foreground">
              Study progress saved.
            </p>
          )}
          <Tabs
            value={
              ["master", "daily", "progress"].includes(view) ? view : "master"
            }
            onValueChange={(next) => {
              const search = new URLSearchParams(params);
              search.set("view", next);
              setParams(search);
            }}
            className="min-w-0 gap-4"
          >
            <TabsList
              variant="line"
              aria-label="Roadmap views"
              className="h-auto! max-w-full flex-wrap justify-start gap-y-2"
            >
              <TabsTrigger value="master" className="h-8! flex-none">
                Master roadmap
              </TabsTrigger>
              <TabsTrigger value="daily" className="h-8! flex-none">
                Daily study plan
              </TabsTrigger>
              <TabsTrigger value="progress" className="h-8! flex-none">
                Progress and replanning
              </TabsTrigger>
            </TabsList>
            <TabsContent value="master">
              <MasterRoadmap
                key={id}
                course={course}
                roadmap={current}
                disabled={pending || historical}
                onChange={update}
              />
            </TabsContent>
            <TabsContent value="daily">
              <DailyPlan
                key={id}
                course={course}
                roadmap={current}
                disabled={pending || historical}
                onChange={update}
              />
            </TabsContent>
            <TabsContent value="progress">
              <ProgressView
                course={course}
                roadmap={current}
                disabled={pending || historical}
                onChange={update}
              />
              {!historical && (
                <details
                  open={params.has("replan") || undefined}
                  className="mt-4 border-y"
                >
                  <summary className={disclosureClass}>
                    Adjust the schedule
                  </summary>
                  <div className="flex flex-col gap-3 pb-3">
                    <Message>
                      Replanning creates a revision and carries forward
                      completed work, time spent, and question attempts.
                    </Message>
                    <AnalysisPicker model={model} />
                    {model.result.data ? (
                      <RoadmapForm
                        key={id + model.id}
                        analysisId={model.id}
                        analysis={model.result.data}
                        existing={current}
                        pending={pending}
                        error={save.error?.message}
                        onSave={submit}
                      />
                    ) : (
                      <AnalysisState course={course} model={model} />
                    )}
                  </div>
                </details>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </>
  );
}

function RoadmapSummary({
  roadmap,
  course,
}: {
  roadmap: Roadmap;
  course: string;
}) {
  const { schedule, analysis_id: id } = roadmap.revision;
  return (
    <div className="flex flex-col gap-2 border-b pb-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
        <span className="font-medium">
          {humanize(schedule.strategy)} preparation
        </span>
        <span className="text-muted-foreground">
          {minutesLabel(schedule.scheduled_minutes)} scheduled
        </span>
        <span className="text-muted-foreground">
          {minutesLabel(roadmap.overview.remaining_minutes)} available remaining
        </span>
        <span className="text-muted-foreground">
          {roadmap.overview.completed_tasks}/{roadmap.overview.total_tasks}{" "}
          tasks complete
        </span>
      </div>
      <Message>{schedule.strategy_reason}</Message>
      {schedule.warnings.length > 0 && (
        <details>
          <summary className={disclosureClass}>
            Planning notes · {schedule.warnings.length}
          </summary>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {schedule.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
      {schedule.exam_insight && (
        <details>
          <summary className={disclosureClass}>Exam insight</summary>
          <Message>{schedule.exam_insight}</Message>
          <SourceEvidence
            course={course}
            sources={schedule.exam_insight_sources}
          />
        </details>
      )}
      <div>
        <ActionLink to={examPath(course, "intelligence", { analysis: id })}>
          Analysis evidence
        </ActionLink>
      </div>
    </div>
  );
}
