import { useWatch, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { StudyPlanResponse } from "@/api/types";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { defaults, modes, settingsSchema, type StudySettings } from "./model";
import { StudySettingsFields } from "./StudySettingsFields";

export function RebudgetDialog({
  plan,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  plan: StudyPlanResponse;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
  onSubmit: (settings: StudySettings) => void;
}) {
  const form = useForm<StudySettings>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      minutes: plan.available_minutes,
      mode: Object.hasOwn(modes, plan.study_mode)
        ? (plan.study_mode as StudySettings["mode"])
        : defaults.mode,
      retrieval:
        plan.retrieval_strategy === "hybrid" ? "hybrid" : defaults.retrieval,
    },
  });
  const minutes = useWatch({ control: form.control, name: "minutes" });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-y-auto"
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>Adjust study time</DialogTitle>
          <DialogDescription>
            Changing the budget can regroup slides and regenerate phase
            guidance. Progress is retained for unchanged slide groups when the
            study mode and retrieval strategy stay the same.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}
          className="space-y-4"
        >
          <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm tabular-nums">
            <span>
              Current budget <strong>{plan.available_minutes} min</strong>
            </span>
            {Number.isFinite(minutes) && minutes !== plan.available_minutes && (
              <span>
                New budget <strong>{minutes} min</strong>
              </span>
            )}
          </div>
          <StudySettingsFields form={form} disabled={pending} />
          {error && (
            <RequestError
              message={error.message}
              retry={() => void form.handleSubmit(onSubmit)()}
            />
          )}
          <DialogFooter>
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <>
                  <Spinner aria-hidden="true" data-icon="inline-start" />{" "}
                  Updating plan…
                </>
              ) : (
                "Regenerate plan"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
