import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Clock3, History, X } from "lucide-react";
import { Link, useLocation, useParams } from "react-router";
import { rebudgetPlan, updatePhaseProgress } from "@/api/client";
import type { LibrarySelection } from "@/api/courses";
import type { StudyPlanResponse } from "@/api/types";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { documentQuery } from "@/features/documents/queries";
import {
  ctPlanQuery,
  firstStudyPhase,
  getPlanSource,
  savedPlansQuery,
  slideLabel,
  studyModeLabel,
  type StudySettings,
} from "./model";
import { PhaseWorkspace } from "./PhaseWorkspace";
import { PlanExport } from "./PlanExport";
import { PlanSource } from "./PlanSource";
import { RebudgetDialog } from "./RebudgetDialog";
import { SlideDepthMatrix } from "./SlideDepthMatrix";

export function CtPlanPage() {
  const { planId = "" } = useParams();
  const { state, search } = useLocation();
  const plan = useQuery(ctPlanQuery(planId));
  const source =
    getPlanSource(planId) ??
    (state as { ctSource?: LibrarySelection } | null)?.ctSource;
  if (plan.isPending)
    return (
      <div className="p-6">
        <Skeleton
          role="status"
          aria-label="Loading study plan"
          className="h-24 w-full"
        />
      </div>
    );
  if (plan.isError && !plan.data)
    return (
      <section className="max-w-3xl space-y-3 p-4 sm:p-6">
        <RequestError
          message={plan.error.message}
          retry={() => void plan.refetch()}
        />
        <Button variant="outline" size="sm" asChild>
          <Link to={"/ct/plans" + search}>Saved plans</Link>
        </Button>
      </section>
    );
  if (!plan.data) return null;
  return (
    <PlanWorkspace
      key={planId}
      plan={plan.data}
      source={source}
      search={search}
    />
  );
}

function PlanWorkspace({
  plan,
  source,
  search,
}: {
  plan: StudyPlanResponse;
  source?: LibrarySelection;
  search: string;
}) {
  const queryClient = useQueryClient();
  const [phaseId, setPhaseId] = useState<string>();
  const [adjustingTime, setAdjustingTime] = useState(false);
  const [sourceView, setSourceView] = useState<{ slide?: number }>();
  const [comparison, setComparison] = useState<{
    before: StudyPlanResponse;
    after: StudyPlanResponse;
  }>();
  const document = useQuery({
    ...documentQuery(source ?? { courseId: "", documentId: "" }),
    enabled: Boolean(source),
  });
  const queryKey = ctPlanQuery(plan.id).queryKey;

  async function cacheUpdatedPlan(next: StudyPlanResponse) {
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, next);
    void queryClient.invalidateQueries({ queryKey: savedPlansQuery.queryKey });
  }

  const progress = useMutation({
    mutationFn: ({
      phase,
      value,
    }: {
      phase: string;
      value: Parameters<typeof updatePhaseProgress>[2];
    }) => updatePhaseProgress(plan.id, phase, value),
    onSuccess: cacheUpdatedPlan,
  });
  const rebudget = useMutation({
    mutationFn: ({
      settings,
    }: {
      settings: StudySettings;
      before: StudyPlanResponse;
    }) =>
      rebudgetPlan(
        plan.id,
        settings.minutes,
        settings.mode,
        settings.retrieval,
      ),
    onSuccess: async (next, { before }) => {
      await cacheUpdatedPlan(next);
      setPhaseId(undefined);
      setComparison({ before, after: next });
      progress.reset();
      setAdjustingTime(false);
    },
  });

  const active =
    plan.phases.find((phase) => phase.id === phaseId) ?? firstStudyPhase(plan);
  const openSource = source
    ? (slide?: number) => setSourceView({ slide })
    : undefined;
  const allocatedSlides = plan.slide_analyses.filter(
    (slide) => slide.allocated_minutes > 0,
  ).length;
  const pending = progress.isPending || rebudget.isPending;

  function selectPhase(id: string) {
    setPhaseId(id);
  }

  function updateProgress(value: Parameters<typeof updatePhaseProgress>[2]) {
    if (!pending && active) {
      setPhaseId(active.id);
      progress.mutate({ phase: active.id, value });
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4 px-4 py-5 sm:px-6">
      <header className="space-y-3 border-b pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight wrap-anywhere">
              {plan.title}
            </h1>
            <p className="text-sm wrap-anywhere text-muted-foreground">
              {document.data ? `${document.data.filename} · ` : ""}
              {studyModeLabel(plan.study_mode)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="ghost" asChild>
              <Link to={"/ct/plans" + search}>
                <History data-icon="inline-start" /> Saved plans
              </Link>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                rebudget.reset();
                setAdjustingTime(true);
              }}
            >
              <Clock3 data-icon="inline-start" /> Adjust time
            </Button>
            <PlanExport planId={plan.id} />
          </div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground tabular-nums">
          <span>
            <strong className="font-medium text-foreground">
              {plan.total_allocated_minutes}/{plan.available_minutes} min
            </strong>{" "}
            allocated
          </span>
          <span>
            <strong className="font-medium text-foreground">
              {plan.remaining_minutes} min
            </strong>{" "}
            remaining
          </span>
          <span>
            <strong className="font-medium text-foreground">
              {allocatedSlides}/{plan.slide_analyses.length}
            </strong>{" "}
            slides scheduled
          </span>
          <span>
            <strong className="font-medium text-foreground">
              {plan.completed_phases}/{plan.total_phases}
            </strong>{" "}
            phases complete
          </span>
        </div>
        <div className="flex max-w-sm items-center gap-2">
          <Progress
            value={plan.completion_pct}
            aria-label="Study plan completion"
            aria-valuenow={plan.completion_pct}
            className="h-1.5"
          />
          <span className="text-xs text-muted-foreground tabular-nums">
            {plan.completion_pct}%
          </span>
        </div>
      </header>

      {!source && (
        <p className="text-xs text-muted-foreground">
          Original file preview unavailable for this plan. Extracted slide
          titles, classifications and generated guidance are available below.
        </p>
      )}
      {comparison && (
        <div className="flex items-start justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <div className="min-w-0 flex-1">
            <div role="status">
              <span className="font-medium">Study plan updated.</span> Budget{" "}
              {comparison.before.available_minutes} →{" "}
              {comparison.after.available_minutes} min · Allocated{" "}
              {comparison.before.total_allocated_minutes} →{" "}
              {comparison.after.total_allocated_minutes} min · Phases{" "}
              {comparison.before.total_phases} → {comparison.after.total_phases}{" "}
              · Completed {comparison.before.completed_phases} →{" "}
              {comparison.after.completed_phases}.
            </div>
            <details className="mt-1">
              <summary className="w-fit cursor-pointer text-xs font-medium">
                Compare phase allocations
              </summary>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {[
                  { label: "Previous plan", phases: comparison.before.phases },
                  { label: "Updated plan", phases: comparison.after.phases },
                ].map(({ label, phases }) => (
                  <div key={label} className="min-w-0">
                    <h3 className="text-xs font-semibold">{label}</h3>
                    {phases.length ? (
                      <ol className="divide-y text-xs">
                        {phases.map((phase) => (
                          <li key={phase.id} className="py-1 wrap-anywhere">
                            <div className="font-medium">
                              {phase.phase_title}
                            </div>
                            <div className="text-muted-foreground tabular-nums">
                              {slideLabel(phase.slide_numbers)} ·{" "}
                              {phase.allocated_minutes} min
                              {phase.completed && " · Complete"}
                            </div>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No phases scheduled
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </details>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss plan update"
            onClick={() => setComparison(undefined)}
          >
            <X />
          </Button>
        </div>
      )}
      {progress.isError && (
        <RequestError
          message={progress.error.message}
          retry={() => {
            if (progress.variables) progress.mutate(progress.variables);
          }}
        />
      )}

      <Tabs defaultValue="phases" className="min-w-0 gap-4">
        <TabsList aria-label="Study plan views" variant="line">
          <TabsTrigger value="phases">Study phases</TabsTrigger>
          <TabsTrigger value="matrix">Slide depth matrix</TabsTrigger>
        </TabsList>
        <TabsContent value="phases" className="min-w-0">
          {active ? (
            <PhaseWorkspace
              plan={plan}
              active={active}
              disabled={pending}
              progressStatus={
                progress.variables?.phase === active.id
                  ? progress.isPending
                    ? "Saving phase progress…"
                    : progress.isSuccess
                      ? "Progress saved"
                      : undefined
                  : undefined
              }
              onSelect={selectPhase}
              onProgress={updateProgress}
              onSource={openSource}
            />
          ) : (
            <WorkspaceState
              icon={BookOpen}
              title="No study phases scheduled"
              description="Check the slide depth matrix or adjust the available time."
            />
          )}
        </TabsContent>
        <TabsContent value="matrix" className="min-w-0">
          <SlideDepthMatrix
            slides={plan.slide_analyses}
            onSource={openSource}
          />
        </TabsContent>
      </Tabs>
      {source && sourceView && (
        <PlanSource
          selection={source}
          slide={sourceView.slide}
          onClose={() => setSourceView(undefined)}
        />
      )}
      {adjustingTime && (
        <RebudgetDialog
          plan={plan}
          pending={rebudget.isPending}
          error={rebudget.error}
          onClose={() => setAdjustingTime(false)}
          onSubmit={(settings) => {
            if (!pending) rebudget.mutate({ settings, before: plan });
          }}
        />
      )}
    </section>
  );
}
