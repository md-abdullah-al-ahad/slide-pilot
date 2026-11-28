import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import {
  requestAnalysis,
  type AnalysisResult,
  type ScoringPolicy,
} from "@/api/exams";
import { Button } from "@/components/ui/button";
import {
  LevelOptions,
  Message,
  Pick,
  TextField,
  disclosureClass,
  gridFields,
} from "./ExamUi";
import { examPath } from "./paths";
import { runQuery, runsQuery } from "./queries";

const weights = {
  academic_baseline: "Academic baseline",
  syllabus_emphasis: "Syllabus emphasis",
  conceptual_role: "Conceptual role",
  prerequisites: "Prerequisites",
  academic_weight: "Academic importance weight",
  historical_marks: "Historical marks",
  recurrence: "Recurrence",
  preparation_gap: "Preparation gap",
};
const keys = Object.keys(weights) as (keyof typeof weights)[];

export function PrioritySettings({
  course,
  id,
  analysis,
}: {
  course: string;
  id: string;
  analysis: AnalysisResult;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: ({
      preparation,
      scoring,
    }: {
      preparation: Record<string, number>;
      scoring: ScoringPolicy;
    }) =>
      requestAnalysis(
        course,
        analysis.syllabus_document_id,
        preparation,
        scoring,
      ),
    onSuccess: (run) => {
      client.setQueryData(runQuery(course, run.id).queryKey, run);
      void client.invalidateQueries({ queryKey: runsQuery(course).queryKey });
    },
  });
  if (!analysis.topics.length) return null;
  return (
    <details className="border-y">
      <summary className={disclosureClass}>
        Update preparation levels and scoring
      </summary>
      <form
        className="flex max-w-3xl flex-col gap-3 pb-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          const data = new FormData(event.currentTarget);
          const preparation: Record<string, number> = {};
          for (const topic of analysis.topics) {
            const value = String(data.get(topic.id) ?? "");
            if (value) preparation[topic.id] = Number(value);
          }
          const scoring = { ...analysis.scoring };
          for (const key of keys) scoring[key] = Number(data.get(key));
          save.mutate(
            { preparation, scoring },
            {
              onSuccess: (run) =>
                void navigate(
                  examPath(course, "intelligence", {
                    analysis: run.id,
                    view: "priorities",
                  }),
                ),
            },
          );
        }}
        key={id}
      >
        <Message>
          Reanalyzing uses your course materials and saves a new revision with
          these settings.
        </Message>
        <div className={gridFields}>
          {analysis.topics.map((topic) => (
            <Pick
              key={topic.id}
              label={`Preparation · ${topic.title}`}
              name={topic.id}
              defaultValue={analysis.preparation[topic.id] ?? ""}
            >
              <LevelOptions />
            </Pick>
          ))}
        </div>
        <details className="border-y">
          <summary className={disclosureClass}>
            Advanced scoring weights
          </summary>
          <div className={gridFields + " pb-3"}>
            {keys.map((key) => (
              <TextField
                key={key}
                label={weights[key]}
                name={key}
                type="number"
                min={
                  key === "academic_baseline"
                    ? 20
                    : key === "academic_weight"
                      ? 0.01
                      : 0
                }
                max={100}
                step="any"
                defaultValue={analysis.scoring[key]}
                required
              />
            ))}
          </div>
        </details>
        {save.isError && <Message error>{save.error.message}</Message>}
        <Button disabled={save.isPending} size="sm" className="self-start">
          {save.isPending
            ? "Queuing analysis…"
            : "Reanalyze with these settings"}
        </Button>
      </form>
    </details>
  );
}
