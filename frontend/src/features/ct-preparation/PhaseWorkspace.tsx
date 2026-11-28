import { Check, ChevronRight, FileText } from "lucide-react";
import type { StudyPhase, StudyPlanResponse } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { MathText } from "@/components/shared/MathText";
import { depths, slideLabel } from "./model";

const confidenceLevels = [
  "1 · Very low",
  "2 · Low",
  "3 · Moderate",
  "4 · High",
  "5 · Very high",
];

function phaseTitle(phase: StudyPhase) {
  const prefix = `Phase ${phase.phase_index}: `;
  return (
    phase.phase_title.startsWith(prefix) &&
    phase.phase_title.length > prefix.length
      ? phase.phase_title.slice(prefix.length)
      : phase.phase_title
  ).replaceAll(" -> ", " → ");
}

function PhaseDetails({
  phase,
  needsReview,
  disabled,
  progressStatus,
  onProgress,
  onSource,
}: {
  phase: StudyPhase;
  needsReview: boolean;
  disabled: boolean;
  progressStatus?: string;
  onProgress: (value: {
    completed?: boolean;
    confidence_rating?: number;
  }) => void;
  onSource?: (slide?: number) => void;
}) {
  const depth =
    depths[phase.primary_depth as keyof typeof depths] ?? phase.primary_depth;
  return (
    <article aria-labelledby="active-phase" className="min-w-0 flex-1">
      <header className="space-y-2 border-b pb-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <span>Phase {phase.phase_index}</span>
          <span aria-hidden="true">·</span>
          <span>{slideLabel(phase.slide_numbers)}</span>
          <span aria-hidden="true">·</span>
          <span>{phase.allocated_minutes} min</span>
          <span aria-hidden="true">·</span>
          <span>{depth}</span>
        </div>
        <h2
          id="active-phase"
          className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere"
        >
          <MathText text={phaseTitle(phase)} />
        </h2>
        {onSource && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => onSource(phase.slide_numbers[0])}
          >
            <FileText data-icon="inline-start" /> Inspect lecture source
          </Button>
        )}
      </header>
      <div className="space-y-5 py-4 text-sm leading-relaxed wrap-anywhere">
        {phase.concepts_to_study.length > 0 && (
          <section className="space-y-1.5">
            <h3 className="font-semibold">Concepts to study</h3>
            <ul className="list-disc space-y-1 pl-5">
              {phase.concepts_to_study.map((concept, index) => (
                <li key={index}>
                  <MathText text={concept} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {phase.what_to_focus && (
          <section className="space-y-1.5">
            <h3 className="font-semibold">What to focus on</h3>
            <div className="whitespace-pre-wrap">
              <MathText text={phase.what_to_focus} />
            </div>
          </section>
        )}
        {phase.what_to_skim && (
          <section className="space-y-1.5">
            <h3 className="font-semibold">What to skim</h3>
            <div className="whitespace-pre-wrap">
              <MathText text={phase.what_to_skim} />
            </div>
          </section>
        )}
        {phase.cross_refs.length > 0 && (
          <section className="space-y-1.5">
            <h3 className="font-semibold">Prerequisites and connections</h3>
            <ul className="divide-y">
              {phase.cross_refs.map((reference, index) => (
                <li key={index} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-1 font-medium">
                    {onSource ? (
                      <button
                        type="button"
                        className="underline decoration-border underline-offset-3 hover:decoration-current"
                        onClick={() => onSource(reference.from_slide_no)}
                        aria-label={`Inspect prerequisite slide ${reference.from_slide_no}`}
                      >
                        Slide {reference.from_slide_no}
                      </button>
                    ) : (
                      <span>Slide {reference.from_slide_no}</span>
                    )}
                    <ChevronRight className="size-3" aria-label="to" />
                    <span>Slide {reference.to_slide_no}</span>
                  </div>
                  <div className="whitespace-pre-wrap text-muted-foreground">
                    <MathText text={reference.note} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {phase.self_check_questions.length > 0 && (
          <details className="border-t pt-3">
            <summary className="w-fit cursor-pointer rounded-sm font-semibold">
              Practice questions ({phase.self_check_questions.length})
            </summary>
            <ol className="mt-2 list-decimal space-y-2 pl-5">
              {phase.self_check_questions.map((question, index) => (
                <li key={index} className="whitespace-pre-wrap">
                  <MathText text={question} />
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div className="flex min-h-8 items-center gap-2">
          <Checkbox
            id="phase-complete"
            checked={phase.completed}
            disabled={disabled}
            onCheckedChange={(value) =>
              onProgress({ completed: value === true })
            }
          />
          <Label htmlFor="phase-complete">Mark phase complete</Label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="phase-confidence">Confidence</Label>
          <Select
            value={phase.confidence_rating?.toString() ?? ""}
            disabled={disabled}
            onValueChange={(value) =>
              onProgress({ confidence_rating: Number(value) })
            }
          >
            <SelectTrigger id="phase-confidence" className="w-34">
              <SelectValue placeholder="Unrated" />
            </SelectTrigger>
            <SelectContent>
              {confidenceLevels.map((label, index) => (
                <SelectItem key={label} value={String(index + 1)}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {needsReview && (
            <span className="text-xs font-medium text-muted-foreground">
              Needs review
            </span>
          )}
        </div>
      </footer>
      <p role="status" className="mt-1 text-xs text-muted-foreground">
        {progressStatus}
      </p>
    </article>
  );
}

export function PhaseWorkspace({
  plan,
  active,
  disabled,
  progressStatus,
  onSelect,
  onProgress,
  onSource,
}: {
  plan: StudyPlanResponse;
  active: StudyPhase;
  disabled: boolean;
  progressStatus?: string;
  onSelect: (id: string) => void;
  onProgress: (value: {
    completed?: boolean;
    confidence_rating?: number;
  }) => void;
  onSource?: (slide?: number) => void;
}) {
  return (
    <div className="grid min-w-0 gap-5 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <nav aria-label="Study phases" className="min-w-0">
        <h2 className="mb-2 hidden text-xs font-medium text-muted-foreground md:block">
          Study order
        </h2>
        <ol className="hidden divide-y rounded-md border md:block">
          {plan.phases.map((phase) => (
            <li key={phase.id}>
              <button
                type="button"
                aria-current={active.id === phase.id ? "step" : undefined}
                onClick={() => onSelect(phase.id)}
                className={cn(
                  "flex w-full items-start gap-2 px-2.5 py-2 text-left hover:bg-muted focus-visible:relative focus-visible:z-10",
                  active.id === phase.id && "bg-accent text-accent-foreground",
                )}
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded border text-xs text-muted-foreground tabular-nums">
                  {phase.completed ? (
                    <Check className="size-3" aria-label="Complete" />
                  ) : (
                    phase.phase_index
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm leading-snug font-medium wrap-anywhere">
                    {phaseTitle(phase)}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                    {slideLabel(phase.slide_numbers)} ·{" "}
                    {phase.allocated_minutes} min
                    {phase.confidence_rating !== null &&
                      ` · Confidence ${phase.confidence_rating}/5`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div className="space-y-1.5 md:hidden">
          <Label htmlFor="mobile-study-phase">Study phase</Label>
          <Select value={active.id} onValueChange={onSelect}>
            <SelectTrigger id="mobile-study-phase" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {plan.phases.map((phase) => (
                <SelectItem value={phase.id} key={phase.id}>
                  {phase.phase_index}. {phaseTitle(phase)}
                  {phase.completed ? " (complete)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </nav>
      <PhaseDetails
        key={active.id}
        phase={active}
        needsReview={plan.low_confidence_phase_ids.includes(active.id)}
        disabled={disabled}
        progressStatus={progressStatus}
        onProgress={onProgress}
        onSource={onSource}
      />
    </div>
  );
}
