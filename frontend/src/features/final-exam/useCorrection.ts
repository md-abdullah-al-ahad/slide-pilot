import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { correctAnalysis, type Corrections } from "@/api/exams";
import { examPath } from "./paths";
import { runQuery, runsQuery } from "./queries";

export function useCorrection(course: string, analysis: string) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const mutation = useMutation({
    mutationFn: (input: Corrections) =>
      correctAnalysis(course, analysis, input),
    onSuccess: (run) => {
      client.setQueryData(runQuery(course, run.id).queryKey, run);
      void client.invalidateQueries({ queryKey: runsQuery(course).queryKey });
    },
  });
  return {
    ...mutation,
    mutate: (input: Corrections) =>
      mutation.mutate(input, {
        onSuccess: (run) =>
          void navigate(
            examPath(course, "intelligence", {
              analysis: run.id,
              view: "review",
            }),
          ),
      }),
  };
}
