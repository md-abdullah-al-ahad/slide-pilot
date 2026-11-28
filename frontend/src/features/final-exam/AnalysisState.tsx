import { ClipboardList } from "lucide-react";
import { useSearchParams } from "react-router";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Spinner } from "@/components/ui/spinner";
import { ActionLink, ExamLoading, Message, Pick } from "./ExamUi";
import { dateLabel, examPath, humanize } from "./paths";
import type { useAnalysis } from "./useAnalysis";

export function AnalysisPicker({
  model,
}: {
  model: ReturnType<typeof useAnalysis>;
}) {
  const [params, setParams] = useSearchParams();
  if ((model.runs.data?.length ?? 0) < 2) return null;
  return (
    <div className="max-w-85">
      <Pick
        label="Analysis revision"
        value={model.id}
        onChange={(event) => {
          const next = new URLSearchParams(params);
          next.set("analysis", event.target.value);
          for (const key of [
            "question",
            "family_id",
            "topic_id",
            "offset",
            "revision",
            "exam",
            "session",
          ])
            next.delete(key);
          setParams(next);
        }}
      >
        {!model.runs.data?.some((run) => run.id === model.id) && (
          <option value={model.id}>Linked revision</option>
        )}
        {model.runs.data?.map((run) => (
          <option key={run.id} value={run.id}>
            {dateLabel(run.created_at)} ·{" "}
            {new Date(run.created_at).toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            ·{" "}
            {humanize(
              model.run.data?.id === run.id
                ? model.run.data.status
                : run.status,
            )}
            {run.parent_id ? " · Revision" : ""}
          </option>
        ))}
      </Pick>
    </div>
  );
}

export function AnalysisState({
  course,
  model,
}: {
  course: string;
  model: ReturnType<typeof useAnalysis>;
}) {
  if (model.runs.isError && !model.id)
    return (
      <RequestError
        message={model.runs.error.message}
        retry={() => void model.runs.refetch()}
      />
    );
  if (model.runs.isPending && !model.id)
    return <ExamLoading label="Loading analyses" />;
  if (!model.id)
    return (
      <WorkspaceState
        icon={ClipboardList}
        title="No examination analysis yet"
        description="Choose a current syllabus from your course library to begin."
        action={
          <ActionLink to={examPath(course, "final")} primary>
            Set up Final Exam Preparation
          </ActionLink>
        }
      />
    );
  if (model.run.isError)
    return (
      <RequestError
        message={model.run.error.message}
        retry={() => void model.run.refetch()}
      />
    );
  if (model.result.isError)
    return (
      <RequestError
        message={model.result.error.message}
        retry={() => void model.result.refetch()}
      />
    );
  const run = model.run.data;
  if (run?.status === "failed")
    return (
      <div className="flex flex-col items-start gap-2">
        <Message error>{run.error ?? "Analysis failed."}</Message>
        <ActionLink to={examPath(course, "final")}>
          Set up another analysis
        </ActionLink>
      </div>
    );
  if (run?.status === "queued" || run?.status === "processing")
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-md border px-3 py-3 text-sm"
      >
        <Spinner aria-hidden="true" />
        {run.status === "queued" ? "Analysis queued" : "Analysis processing"}
      </div>
    );
  return <ExamLoading label="Loading examination analysis" />;
}
