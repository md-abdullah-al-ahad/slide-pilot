import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock3 } from "lucide-react";
import { useSearchParams } from "react-router";
import { questionKinds } from "@/api/exams";
import {
  updateSession,
  type ExamQuestion,
  type ExamSectionSpec,
  type SimulationSession,
} from "@/api/simulation";
import { MathText } from "@/components/shared/MathText";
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
import {
  ActionLink,
  CheckField,
  ExamHeader,
  ExamLoading,
  Message,
  Pick,
  TextField,
} from "@/features/final-exam/ExamUi";
import { examPath, humanize } from "@/features/final-exam/paths";
import { sessionQuery, sessionsQuery } from "@/features/final-exam/queries";
import { SourceEvidence } from "@/features/final-exam/SourceEvidence";
import { PostExamReviewView } from "./PostExamReview";

type SessionUpdate = Parameters<typeof updateSession>[2];

export function SessionWorkspace({
  course,
  id,
}: {
  course: string;
  id: string;
}) {
  const query = useQuery({
    ...sessionQuery(course, id),
    refetchOnWindowFocus: "always",
  });
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async (input: SessionUpdate) => {
      await client.cancelQueries({
        queryKey: sessionQuery(course, id).queryKey,
      });
      return updateSession(course, id, input);
    },
    onSuccess: (next) => {
      client.setQueryData(sessionQuery(course, id).queryKey, next);
      void client.invalidateQueries({
        queryKey: sessionsQuery(course).queryKey,
      });
    },
    onError: () => {
      void query.refetch();
    },
  });
  if (query.isPending)
    return <ExamLoading label="Loading examination session" />;
  const session = query.data;
  if (!session)
    return (
      <RequestError
        message={query.error?.message ?? "Examination session unavailable."}
        retry={() => void query.refetch()}
      />
    );
  const ended =
    session.status === "completed" || session.status === "timed_out";

  return (
    <>
      <ExamHeader
        title={session.exam.title}
        meta={`${humanize(session.status)} · ${humanize(session.exam.mode)}`}
      >
        <ActionLink
          to={examPath(course, "practice", {
            analysis: session.analysis_id,
            view: "history",
          })}
        >
          Attempt history
        </ActionLink>
      </ExamHeader>
      {query.isError && (
        <RequestError
          message={query.error.message}
          retry={() => void query.refetch()}
        />
      )}
      {ended ? (
        <PostExamReviewView course={course} session={session} />
      ) : (
        <ActiveExam
          session={session}
          updatedAt={query.dataUpdatedAt}
          pending={save.isPending}
          error={save.error?.message}
          onUpdate={(input) => {
            if (!save.isPending) save.mutate(input);
          }}
          onSync={() => {
            if (!save.isPending) void query.refetch();
          }}
        />
      )}
    </>
  );
}

function Timer({
  initial,
  updatedAt,
  active,
  onSync,
}: {
  initial: number | null;
  updatedAt: number;
  active: boolean;
  onSync: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const remaining =
    initial === null
      ? null
      : Math.max(
          0,
          initial -
            (active ? Math.max(0, Math.floor((now - updatedAt) / 1000)) : 0),
        );
  useEffect(() => {
    if (!active || initial === null) return;
    const clock = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(clock);
  }, [active, initial]);
  useEffect(() => {
    if (active && remaining === 0) onSync();
    // Verify expiry against the server once per transition to zero.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, remaining]);

  const formatted =
    remaining === null
      ? "Untimed"
      : [Math.floor(remaining / 60), remaining % 60]
          .map((part) => String(part).padStart(2, "0"))
          .join(":");
  return (
    <span
      className="flex items-center gap-1.5 font-semibold tabular-nums"
      role="timer"
      aria-label="Time remaining"
    >
      <Clock3 size={16} aria-hidden="true" />
      {formatted}
      {active && remaining === 0 && (
        <span className="ml-1 text-xs font-normal text-muted-foreground">
          Confirming expiry…
        </span>
      )}
    </span>
  );
}

function ActiveExam({
  session,
  updatedAt,
  pending,
  error,
  onUpdate,
  onSync,
}: {
  session: SimulationSession;
  updatedAt: number;
  pending: boolean;
  error?: string;
  onUpdate: (input: SessionUpdate) => void;
  onSync: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const [confirm, setConfirm] = useState(false);
  const [focused, setFocused] = useState(false);
  const current =
    session.exam.sections.find((section) =>
      section.questions.some((question) => question.id === params.get("q")),
    ) ?? session.exam.sections[0];
  const question =
    current?.questions.find((item) => item.id === params.get("q")) ??
    current?.questions[0];
  const state = question && session.responses[question.id];
  const active = session.status === "in_progress";
  const attempted = Object.values(session.responses).filter(
    (item) => item.attempted,
  ).length;
  const all = session.exam.sections.flatMap((section) => section.questions);
  function select(id: string) {
    const next = new URLSearchParams(params);
    next.set("q", id);
    setParams(next, { replace: true });
  }
  function save(changes: Partial<NonNullable<typeof state>>) {
    if (!question || !state) return;
    onUpdate({
      action: "save_progress",
      responses: { [question.id]: { ...state, ...changes } },
    });
  }
  return (
    <div
      className={
        focused
          ? "fixed inset-0 z-40 flex flex-col gap-4 overflow-auto bg-container p-4 sm:p-6"
          : "flex flex-col gap-4"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/35 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <Timer
            initial={session.remaining_seconds}
            updatedAt={updatedAt}
            active={active}
            onSync={onSync}
          />
          <span className="tabular-nums">
            Selected marks: {session.selected_marks}
            {session.exam.total_marks === null
              ? ""
              : ` / ${session.exam.total_marks}`}
          </span>
          <span className="text-muted-foreground">
            {attempted}/{all.length} attempted
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => setFocused(!focused)}
          >
            {focused ? "Exit focus view" : "Focus view"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => onUpdate({ action: active ? "pause" : "resume" })}
          >
            {active ? "Pause" : "Resume"}
          </Button>
          <Button size="sm" disabled={pending} onClick={() => setConfirm(true)}>
            Complete examination
          </Button>
        </div>
      </div>
      {error && <Message error>{error}</Message>}
      {!active && (
        <p role="status" className="text-sm font-medium">
          Session paused
        </p>
      )}
      <Message>{session.exam.disclaimer}</Message>
      {session.selection_errors.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {session.selection_errors.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {current && question && (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
          <nav
            aria-label="Examination questions"
            className="flex min-w-0 flex-col gap-3"
          >
            <Pick
              label="Section"
              value={current.id}
              onChange={(event) => {
                const first = session.exam.sections.find(
                  (section) => section.id === event.target.value,
                )?.questions[0];
                if (first) select(first.id);
              }}
            >
              {session.exam.sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.title}
                </option>
              ))}
            </Pick>
            <div className="flex flex-wrap gap-1.5">
              {current.questions.map((item) => {
                const flags = session.responses[item.id];
                const status = [
                  item.compulsory ? "compulsory" : "optional",
                  flags?.selected ? "selected" : "unselected",
                  flags?.attempted ? "attempted" : "unattempted",
                  flags?.marked_for_review ? "flagged" : "",
                ]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <Button
                    key={item.id}
                    aria-current={item.id === question.id ? "step" : undefined}
                    title={status}
                    aria-label={`Question ${item.label}, ${status}`}
                    size="sm"
                    variant={item.id === question.id ? "default" : "outline"}
                    onClick={() => select(item.id)}
                  >
                    {item.label}
                    {flags?.attempted && <span aria-hidden="true">✓</span>}
                    {flags?.marked_for_review && (
                      <span aria-hidden="true">⚑</span>
                    )}
                  </Button>
                );
              })}
            </div>
            <Message>
              {current.selection_mode === "all"
                ? "Answer all questions"
                : `Choose ${current.required_count} of ${current.questions.length}`}
              {current.compulsory_labels.length > 0 &&
                ` · Compulsory: ${current.compulsory_labels.join(", ")}`}
            </Message>
          </nav>
          <div className="flex max-w-4xl min-w-0 flex-col gap-4">
            <ExamQuestionText
              course={session.course_id}
              question={question}
              section={current}
            />
            {state && (
              <fieldset
                disabled={pending}
                className="flex min-w-0 flex-col gap-3 border-t pt-3"
              >
                <legend className="sr-only">Question progress</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <CheckField
                    checked={state.selected}
                    disabled={
                      pending ||
                      question.compulsory ||
                      current.selection_mode === "all"
                    }
                    onChange={(event) =>
                      save({ selected: event.target.checked })
                    }
                  >
                    Selected for attempt
                  </CheckField>
                  <CheckField
                    checked={state.attempted}
                    onChange={(event) =>
                      save({ attempted: event.target.checked })
                    }
                  >
                    Attempted
                  </CheckField>
                  <CheckField
                    checked={state.marked_for_review}
                    onChange={(event) =>
                      save({ marked_for_review: event.target.checked })
                    }
                  >
                    Mark for review
                  </CheckField>
                </div>
                <form
                  key={question.id + state.note}
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    save({
                      note: String(
                        new FormData(event.currentTarget).get("note") ?? "",
                      ),
                    });
                  }}
                >
                  <TextField
                    name="note"
                    label="Short note (optional)"
                    maxLength={600}
                    defaultValue={state.note}
                  />
                  <Button variant="outline" size="sm" className="mb-0.5">
                    Save note
                  </Button>
                </form>
              </fieldset>
            )}
            <div className="flex flex-wrap gap-2">
              {all.indexOf(question) > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => select(all[all.indexOf(question) - 1].id)}
                >
                  Previous question
                </Button>
              )}
              {all.indexOf(question) < all.length - 1 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => select(all[all.indexOf(question) + 1].id)}
                >
                  Next question
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Complete examination?</DialogTitle>
            <DialogDescription>
              {session.selection_valid
                ? "This ends the timer and opens the self-assessment review."
                : "The current selection has unresolved rules. You can still end the timer and review your work."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Keep studying
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                setConfirm(false);
                onUpdate({ action: "complete" });
              }}
            >
              Finish session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ExamQuestionText({
  course,
  question,
  section,
}: {
  course: string;
  question: ExamQuestion;
  section: ExamSectionSpec;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-3">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b pb-2">
        <div>
          <Message>{section.title}</Message>
          <h2 className="text-lg font-semibold tracking-tight">
            Question {question.label}
          </h2>
        </div>
        <Message>
          {question.marks === null
            ? "Marks unspecified"
            : `${question.marks} marks`}{" "}
          · {question.compulsory ? "Compulsory" : "Optional"} ·{" "}
          {questionKinds[question.kind]}
        </Message>
      </header>
      <Message>{question.origin_label}</Message>
      <div className="text-base leading-relaxed wrap-anywhere whitespace-pre-wrap">
        <MathText text={question.text} />
      </div>
      <SourceEvidence
        course={course}
        sources={question.sources}
        label="Question source"
      />
      <SourceEvidence
        course={course}
        sources={question.visual_sources}
        label="Figure or table"
      />
      <ul className="divide-y border-t empty:hidden">
        {question.subparts.map((part) => (
          <li key={part.id} className="flex flex-col gap-2 py-3">
            <p className="text-sm font-medium">
              {part.label}
              {part.marks === null ? "" : ` · ${part.marks} marks`}
            </p>
            <div className="text-base leading-relaxed wrap-anywhere whitespace-pre-wrap">
              <MathText text={part.text} />
            </div>
            <SourceEvidence
              course={course}
              sources={part.sources}
              label="Subpart source"
            />
            <SourceEvidence
              course={course}
              sources={part.visual_sources}
              label="Figure or table"
            />
          </li>
        ))}
      </ul>
    </article>
  );
}
