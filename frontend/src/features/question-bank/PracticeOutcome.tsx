import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  logAttempt,
  outcomeLabels,
  type Outcome,
  type Roadmap,
} from "@/api/preparation";
import { Button } from "@/components/ui/button";
import { dateLabel } from "@/features/final-exam/paths";
import { roadmapQuery } from "@/features/final-exam/queries";
import { Field, Message, Pick, TextArea } from "@/features/final-exam/ExamUi";

export function PracticeOutcome({
  course,
  roadmap,
  question,
}: {
  course: string;
  roadmap: Roadmap;
  question: string;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: ({ outcome, note }: { outcome: Outcome; note: string }) =>
      logAttempt(course, roadmap.revision.id, question, outcome, note),
    onSuccess: async (next) => {
      const key = roadmapQuery(course, next.revision.id).queryKey;
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, next);
      void client.invalidateQueries({
        queryKey: ["roadmaps", course, "revision"],
      });
    },
  });
  const attempts = roadmap.attempts
    .filter((item) => item.question_id === question)
    .reverse();
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t pt-3">
      <h3 className="text-sm font-semibold">Question practice</h3>
      {attempts.length > 0 && (
        <ul className="divide-y border-y">
          {attempts.map((item) => (
            <li key={item.attempt_id} className="py-1.5 text-sm">
              {outcomeLabels[item.outcome]} · {dateLabel(item.recorded_at)}
              {item.note && (
                <p className="wrap-anywhere text-muted-foreground">
                  {item.note}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex max-w-md flex-col items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          const data = new FormData(event.currentTarget);
          save.mutate({
            outcome: data.get("outcome") as Outcome,
            note: String(data.get("note") ?? ""),
          });
        }}
      >
        <Pick label="Practice outcome" name="outcome" defaultValue="solved">
          {Object.entries(outcomeLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Pick>
        <Field label="Practice note (optional)">
          <TextArea name="note" maxLength={600} rows={2} />
        </Field>
        <Button size="sm" variant="outline" disabled={save.isPending}>
          Log question practice
        </Button>
        {save.isError && <Message error>{save.error.message}</Message>}
        {save.isSuccess && (
          <p role="status" className="text-sm text-muted-foreground">
            Practice outcome recorded.
          </p>
        )}
      </form>
    </div>
  );
}
