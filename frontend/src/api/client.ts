import type { StudyPlanResponse, StudyPlanSummary } from "./types";

export async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: unknown };
    if (typeof data.detail === "string" && data.detail) return data.detail;
    if (Array.isArray(data.detail)) {
      const errors = data.detail.flatMap((item: unknown) => {
        if (
          !item ||
          typeof item !== "object" ||
          !("msg" in item) ||
          typeof item.msg !== "string"
        )
          return [];
        const field =
          "loc" in item && Array.isArray(item.loc)
            ? item.loc.slice(1).join(" / ").replaceAll("_", " ")
            : "";
        return [field ? field + " · " + item.msg : item.msg];
      });
      if (errors.length) return errors.join(". ");
    }
    return `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

export async function listPlans(
  signal?: AbortSignal,
): Promise<StudyPlanSummary[]> {
  const res = await fetch("/api/plans", { signal });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as StudyPlanSummary[];
}

export async function getPlan(
  planId: string,
  signal?: AbortSignal,
): Promise<StudyPlanResponse> {
  const res = await fetch(`/api/plans/${encodeURIComponent(planId)}`, {
    signal,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as StudyPlanResponse;
}

export async function generatePlan(params: {
  file?: File | null;
  sampleId?: string;
  syllabusText: string;
  availableMinutes: number;
  studyMode: string;
  retrievalStrategy: string;
}): Promise<StudyPlanResponse> {
  const form = new FormData();
  if (params.file) {
    form.append("file", params.file);
  } else if (params.sampleId) {
    form.append("sample_id", params.sampleId);
  }
  form.append("syllabus_text", params.syllabusText);
  form.append("available_minutes", String(params.availableMinutes));
  form.append("study_mode", params.studyMode);
  form.append("retrieval_strategy", params.retrievalStrategy);

  const res = await fetch("/api/plans/generate", {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as StudyPlanResponse;
}

export async function rebudgetPlan(
  planId: string,
  availableMinutes: number,
  studyMode: string,
  retrievalStrategy?: string,
): Promise<StudyPlanResponse> {
  const res = await fetch(`/api/plans/${encodeURIComponent(planId)}/rebudget`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      available_minutes: availableMinutes,
      study_mode: studyMode,
      retrieval_strategy: retrievalStrategy,
    }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as StudyPlanResponse;
}

export async function updatePhaseProgress(
  planId: string,
  phaseId: string,
  payload: { completed?: boolean; confidence_rating?: number },
): Promise<StudyPlanResponse> {
  const res = await fetch(
    `/api/plans/${encodeURIComponent(planId)}/phases/${encodeURIComponent(phaseId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as StudyPlanResponse;
}

export async function deletePlan(planId: string): Promise<void> {
  const res = await fetch(`/api/plans/${encodeURIComponent(planId)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export function planExportUrl(planId: string, format: string): string {
  return `/api/plans/${encodeURIComponent(planId)}/export?format=${encodeURIComponent(format)}`;
}

export async function exportPlanText(
  planId: string,
  format: string,
): Promise<string> {
  const res = await fetch(planExportUrl(planId, format));
  if (!res.ok) throw new Error(await parseError(res));
  return await res.text();
}
