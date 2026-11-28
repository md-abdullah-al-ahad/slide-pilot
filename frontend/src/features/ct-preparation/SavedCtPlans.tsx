import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Ellipsis, Plus, Trash2 } from "lucide-react";
import { Link, useOutletContext } from "react-router";
import { toast } from "sonner";
import { deletePlan } from "@/api/client";
import type { StudyPlanSummary } from "@/api/types";
import type { WorkspaceContext } from "@/components/layout/WorkspaceLayout";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  ctPlanPath,
  ctPlanQuery,
  forgetPlanSource,
  getPlanSource,
  savedPlansQuery,
  studyModeLabel,
} from "./model";

const createdDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function SavedCtPlansPage() {
  const { course } = useOutletContext<WorkspaceContext>();
  const newPlan =
    "/ct" + (course ? "?" + new URLSearchParams({ course: course.id }) : "");
  const plans = useQuery(savedPlansQuery);
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<StudyPlanSummary | null>(null);
  const remove = useMutation({
    mutationFn: deletePlan,
    onSuccess: async (_, planId) => {
      await queryClient.cancelQueries({ queryKey: savedPlansQuery.queryKey });
      queryClient.setQueryData<StudyPlanSummary[]>(
        savedPlansQuery.queryKey,
        (current) => current?.filter((plan) => plan.id !== planId),
      );
      queryClient.removeQueries({ queryKey: ctPlanQuery(planId).queryKey });
      forgetPlanSource(planId);
      setTarget(null);
      toast.success("Study plan deleted");
      void queryClient.invalidateQueries({
        queryKey: savedPlansQuery.queryKey,
      });
    },
  });

  function chooseTarget(plan: StudyPlanSummary | null) {
    if (remove.isPending) return;
    remove.reset();
    setTarget(plan);
  }

  return (
    <section className="flex max-w-4xl flex-col gap-4 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <h1 className="text-xl font-semibold tracking-tight">
          Saved study plans
        </h1>
        <Button size="sm" asChild>
          <Link to={newPlan}>
            <Plus data-icon="inline-start" /> New study plan
          </Link>
        </Button>
      </header>
      {plans.isPending ? (
        <Skeleton
          role="status"
          aria-label="Loading saved plans"
          className="h-24 w-full"
        />
      ) : plans.isError ? (
        <RequestError
          message={plans.error.message}
          retry={() => void plans.refetch()}
        />
      ) : plans.data.length === 0 ? (
        <WorkspaceState
          icon={BookOpen}
          title="No saved study plans"
          description="Generated plans and your phase progress appear here."
        />
      ) : (
        <ul className="divide-y rounded-md border">
          {plans.data.map((plan) => {
            const path = ctPlanPath(
              plan.id,
              getPlanSource(plan.id)?.courseId ?? course?.id,
            );
            const when = new Date(plan.created_at);
            return (
              <li
                key={plan.id}
                className="flex min-w-0 items-center gap-2 px-3 hover:bg-muted/60"
              >
                <Link
                  to={path}
                  className="flex min-w-0 flex-1 items-start gap-2 py-3"
                >
                  <BookOpen
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="font-medium wrap-anywhere">
                      {plan.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      <span>{studyModeLabel(plan.study_mode)}</span>
                      <span>{plan.total_allocated_minutes} min</span>
                      <span>
                        {plan.completed_phases}/{plan.total_phases} phases
                        complete
                      </span>
                      {Number.isFinite(when.getTime()) && (
                        <time dateTime={plan.created_at}>
                          {createdDate.format(when)}
                        </time>
                      )}
                    </div>
                  </div>
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Actions for ${plan.title}`}
                    >
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link to={path}>Open study plan</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => chooseTarget(plan)}
                    >
                      <Trash2 /> Delete plan
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) chooseTarget(null);
        }}
      >
        <DialogContent
          className="max-h-[calc(100svh-2rem)] overflow-y-auto"
          showCloseButton={!remove.isPending}
        >
          <DialogHeader>
            <DialogTitle>Delete study plan?</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Delete “{target?.title}” and its saved phase progress. This action
              is permanent.
            </DialogDescription>
          </DialogHeader>
          {remove.isError && (
            <p role="alert" className="text-sm text-destructive">
              {remove.error.message}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={remove.isPending}
              onClick={() => chooseTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (target) remove.mutate(target.id);
              }}
            >
              {remove.isPending ? (
                <>
                  <Spinner aria-hidden="true" data-icon="inline-start" />{" "}
                  Deleting…
                </>
              ) : (
                "Delete plan"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
