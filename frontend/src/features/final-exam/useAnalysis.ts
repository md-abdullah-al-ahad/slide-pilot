import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { analysisQuery, runQuery, runsQuery } from "./queries";

export function useAnalysis(course: string) {
  const [params] = useSearchParams();
  const runs = useQuery(runsQuery(course));
  const id = params.get("analysis") ?? runs.data?.[0]?.id ?? "";
  const run = useQuery({ ...runQuery(course, id), enabled: Boolean(id) });
  const result = useQuery({
    ...analysisQuery(course, id),
    enabled: run.data?.status === "ready",
  });
  return { id, runs, run, result };
}
