import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import {
  submitReview,
  type QuestionReviewInput,
  type ReviewOutcome,
  type SimulationSession,
} from "@/api/simulation";
import { MathText } from "@/components/shared/MathText";
import { Button } from "@/components/ui/button";
import {
  ActionLink,
  CheckField,
  ExamSection,
  Field,
  Message,
  Pick,
  TextArea,
  TextField,
  disclosureClass,
  gridFields,
} from "@/features/final-exam/ExamUi";
import { examPath, humanize } from "@/features/final-exam/paths";
import {
  analysisQuery,
  sessionQuery,
  sessionsQuery,
} from "@/features/final-exam/queries";
import { SourceEvidence } from "@/features/final-exam/SourceEvidence";

const outcomes: Record<ReviewOutcome, string> = {
  solved: "Solved",
  partial: "Partly solved",
  stuck: "Unsolved",
  unattempted: "Unattempted",
};

export function PostExamReviewView({
  course,
  session,
}: {
  course: string;
  session: SimulationSession;
}) {
  const [editing, setEditing] = useState(!session.review);
  const [formError, setFormError] = useState("");
  const client = useQueryClient();
  const query = useQuery(analysisQuery(course, session.analysis_id));
  const save = useMutation({
    mutationFn: (input: Parameters<typeof submitReview>[2]) =>
      submitReview(course, session.id, input),
    onSuccess: (next) => {
      client.setQueryData(sessionQuery(course, session.id).queryKey, next);
      void client.invalidateQueries({
        queryKey: sessionsQuery(course).queryKey,
      });
      void client.invalidateQueries({ queryKey: ["roadmaps", course] });
      setEditing(false);
    },
  });
  const questions = session.exam.sections.flatMap(
    (section) => section.questions,
  );
  const review = session.review;
  const topics = query.data?.topics ?? [];
  const names = new Map(topics.map((topic) => [topic.id, topic.title]));
  const topicName = (id: string) => names.get(id) ?? id;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const number = (name: string) =>
      text(name) === "" ? null : Number(text(name));
    const entries: QuestionReviewInput[] = [];
    for (const question of questions) {
      const id = question.id;
      const marks = number("marks-" + id);
      const time = number("minutes-" + id);
      if (
        marks !== null &&
        (!Number.isFinite(marks) ||
          marks < 0 ||
          marks > (question.marks ?? 10000))
      ) {
        setFormError(`Review marks for question ${question.label}.`);
        return;
      }
      if (
        time !== null &&
        (!Number.isInteger(time) || time < 0 || time > 360)
      ) {
        setFormError(
          `Enter whole minutes from 0 to 360 for question ${question.label}.`,
        );
        return;
      }
      entries.push({
        question_id: id,
        outcome: text("outcome-" + id) as ReviewOutcome,
        self_assessed_marks: marks,
        time_spent_minutes: time,
        time_difficulty: data.has("difficulty-" + id),
        weakness_note: text("weakness-" + id),
        weak_topic_ids: data.getAll("topics-" + id).map(String),
      });
    }
    const weaknesses = text("weaknesses")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (weaknesses.length > 20) {
      setFormError("Enter up to 20 conceptual weaknesses.");
      return;
    }
    setFormError("");
    save.mutate({
      outcomes: entries,
      time_management_difficulty: data.has("time_difficulty"),
      time_management_note: text("time_note"),
      conceptual_weaknesses: weaknesses,
      sync_to_roadmap: data.has("sync_to_roadmap"),
      use_model: data.has("use_model"),
    });
  }
  return (
    <>
      <ExamSection
        title="Post-examination review"
        action={
          !editing && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditing(true);
                save.reset();
              }}
            >
              Edit review
            </Button>
          )
        }
      >
        <Message>
          {review?.disclaimer ??
            "Record your own outcomes and marks to guide revision. These are self-reported assessments."}
        </Message>
        {session.status === "timed_out" && (
          <p role="status" className="text-sm font-medium">
            Time expired
          </p>
        )}
        {editing ? (
          <form
            className="flex max-w-4xl flex-col gap-3"
            onSubmit={submit}
            noValidate
          >
            <fieldset
              disabled={save.isPending}
              className="flex min-w-0 flex-col gap-3"
            >
              <ul className="divide-y rounded-md border">
                {questions.map((question) => {
                  const saved = review?.outcomes.find(
                    (item) => item.question_id === question.id,
                  );
                  const id = question.id;
                  return (
                    <li key={id} className="px-3 py-2">
                      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,13rem)] sm:items-end">
                        <div>
                          <p className="text-sm font-medium">
                            Question {question.label}
                            {question.marks === null
                              ? ""
                              : ` · ${question.marks} marks`}
                          </p>
                          <p className="line-clamp-2 text-sm wrap-anywhere text-muted-foreground">
                            {question.text}
                          </p>
                        </div>
                        <Pick
                          label={`Outcome · Question ${question.label}`}
                          name={"outcome-" + id}
                          defaultValue={
                            saved?.outcome ??
                            (session.responses[id]?.attempted
                              ? "partial"
                              : "unattempted")
                          }
                        >
                          {Object.entries(outcomes).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </Pick>
                      </div>
                      <details>
                        <summary className={disclosureClass}>
                          Question and review details
                        </summary>
                        <div className="flex min-w-0 flex-col gap-2 pb-2">
                          <div className="text-sm wrap-anywhere whitespace-pre-wrap">
                            <MathText text={question.text} />
                          </div>
                          <SourceEvidence
                            course={course}
                            sources={[
                              ...question.sources,
                              ...question.visual_sources,
                            ]}
                          />
                          <div className={gridFields}>
                            <TextField
                              label="Self-assessed marks"
                              name={"marks-" + id}
                              type="number"
                              min={0}
                              max={question.marks ?? 10000}
                              step="any"
                              defaultValue={saved?.self_assessed_marks ?? ""}
                            />
                            <TextField
                              label="Time spent (minutes)"
                              name={"minutes-" + id}
                              type="number"
                              min={0}
                              max={360}
                              defaultValue={saved?.time_spent_minutes ?? ""}
                            />
                          </div>
                          <CheckField
                            name={"difficulty-" + id}
                            defaultChecked={saved?.time_difficulty}
                          >
                            Time pressure on this question
                          </CheckField>
                          <TextField
                            label="Conceptual weakness or note"
                            name={"weakness-" + id}
                            maxLength={600}
                            defaultValue={saved?.weakness_note ?? ""}
                          />
                          {topics.length > 0 && (
                            <Pick
                              label="Weak topics (select multiple)"
                              name={"topics-" + id}
                              multiple
                              size={Math.min(4, Math.max(2, topics.length))}
                              defaultValue={saved?.weak_topic_ids ?? []}
                            >
                              {topics.map((topic) => (
                                <option key={topic.id} value={topic.id}>
                                  {topic.title}
                                </option>
                              ))}
                            </Pick>
                          )}
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
              <CheckField
                name="time_difficulty"
                defaultChecked={review?.time_management_difficulty}
              >
                I had difficulty managing time
              </CheckField>
              <TextField
                label="Time management note"
                name="time_note"
                maxLength={600}
                defaultValue={review?.time_management_note ?? ""}
              />
              <Field label="Conceptual weaknesses (one per line)">
                <TextArea
                  name="weaknesses"
                  rows={2}
                  defaultValue={review?.conceptual_weaknesses.join("\n")}
                />
              </Field>
              <CheckField
                name="sync_to_roadmap"
                defaultChecked={review?.synced_to_roadmap ?? true}
              >
                Sync historical question outcomes to study progress
              </CheckField>
              <CheckField name="use_model">
                Use optional model-assisted review guidance
              </CheckField>
            </fieldset>
            {formError && <Message error>{formError}</Message>}
            {save.isError && <Message error>{save.error.message}</Message>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={save.isPending}>
                {save.isPending ? "Saving review…" : "Save post-exam review"}
              </Button>
              {review && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={save.isPending}
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
        ) : (
          review && (
            <>
              <p role="status" className="text-sm font-medium">
                Reviewed
                {review.synced_to_roadmap ? " · Synced to study progress" : ""}
              </p>
              <Message>
                {review.solved_count} solved · {review.partial_count} partial ·{" "}
                {review.stuck_count} unsolved · {review.unattempted_count}{" "}
                unattempted
              </Message>
              {review.self_reported_marks_earned !== null && (
                <Message>
                  {review.self_reported_marks_earned}
                  {review.self_reported_marks_possible === null
                    ? ""
                    : ` / ${review.self_reported_marks_possible}`}{" "}
                  self-reported marks
                </Message>
              )}
              {review.time_management_note && (
                <p className="text-sm">
                  Time management · {review.time_management_note}
                </p>
              )}
              <ul className="divide-y rounded-md border">
                {review.outcomes.map((outcome) => {
                  const question = questions.find(
                    (item) => item.id === outcome.question_id,
                  );
                  return (
                    <li
                      key={outcome.question_id}
                      className="flex flex-wrap justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <span>Question {question?.label ?? "—"}</span>
                      <span className="text-muted-foreground">
                        {outcomes[outcome.outcome]}
                        {outcome.self_assessed_marks === null
                          ? ""
                          : ` · ${outcome.self_assessed_marks} self-assessed marks`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          )
        )}
      </ExamSection>
      {review && !editing && (
        <ExamSection
          title="Revision and follow-up"
          action={
            <ActionLink
              primary
              to={examPath(course, "roadmap", {
                analysis: session.analysis_id,
                view: "progress",
                replan: "1",
              })}
            >
              Review study roadmap
            </ActionLink>
          }
        >
          {review.weak_topic_ids.length > 0 && (
            <Message>
              Weak topics · {review.weak_topic_ids.map(topicName).join(", ")}
            </Message>
          )}
          {review.concepts_to_revise.length > 0 && (
            <Message>Revise · {review.concepts_to_revise.join(", ")}</Message>
          )}
          {review.conceptual_weaknesses.length > 0 && (
            <ul className="list-disc pl-5 text-sm">
              {review.conceptual_weaknesses.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          )}
          {review.weak_family_ids.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {review.weak_family_ids.map((id) => (
                <ActionLink
                  key={id}
                  to={examPath(course, "questions", {
                    analysis: session.analysis_id,
                    family_id: id,
                  })}
                >
                  {query.data?.families.find((family) => family.id === id)
                    ?.title ?? "Weak question family"}
                </ActionLink>
              ))}
            </div>
          )}
          <ul className="divide-y">
            {review.recommended_practice.map((item) => (
              <li
                key={item.topic_id}
                className="flex flex-col gap-2 py-2 text-sm"
              >
                <h3 className="font-medium">{item.topic_title}</h3>
                <p>{item.reason}</p>
                <SourceEvidence course={course} sources={item.sources} />
                <ul className="flex flex-wrap gap-2">
                  {item.question_ids.map((id) => {
                    const question = query.data?.questions.find(
                      (entry) => entry.id === id,
                    );
                    const paper = query.data?.papers.find(
                      (entry) => entry.id === question?.paper_id,
                    );
                    return (
                      <li key={id}>
                        <Link
                          className="underline underline-offset-2"
                          to={examPath(course, "questions", {
                            analysis: session.analysis_id,
                            question: id,
                          })}
                        >
                          Question {question?.label ?? "source"}
                          {paper?.year ? ` · ${paper.year}` : ""}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          {Object.keys(review.priority_adjustments).length > 0 && (
            <details>
              <summary className={disclosureClass}>
                Preparation priority adjustments
              </summary>
              <ul className="divide-y">
                {Object.entries(review.priority_adjustments).map(
                  ([id, action]) => (
                    <li key={id} className="py-1 text-sm">
                      {topicName(id)} · {humanize(action)}
                    </li>
                  ),
                )}
              </ul>
            </details>
          )}
        </ExamSection>
      )}
    </>
  );
}
