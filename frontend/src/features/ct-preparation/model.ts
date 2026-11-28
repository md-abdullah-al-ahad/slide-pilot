import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { getPlan, listPlans } from "@/api/client";
import type { LibrarySelection } from "@/api/courses";
import type { StudyPlanResponse } from "@/api/types";
import { readPreference, writePreference } from "@/lib/preferences";

export const modes = {
  quick_cram: {
    label: "Quick Cram",
    detail: "Focus on essential slides and key concepts.",
  },
  ct_prep: {
    label: "CT Preparation",
    detail: "Balance core understanding with self-check practice.",
  },
  deep_mastery: {
    label: "Deep Mastery",
    detail: "Study the reasoning and connections in greater depth.",
  },
};

export const depths = {
  skip: "Skip",
  skim: "Skim",
  core: "Core",
  deep_dive: "Deep Dive",
};

export const settingsSchema = z.object({
  minutes: z
    .number("Enter your available minutes.")
    .int("Use whole minutes.")
    .min(15, "Enter at least 15 minutes.")
    .max(360, "Enter at most 360 minutes."),
  mode: z.enum(["quick_cram", "ct_prep", "deep_mastery"]),
  retrieval: z.enum(["bm25", "hybrid"]),
});

export type StudySettings = z.infer<typeof settingsSchema>;

export const defaults: StudySettings = {
  minutes: 60,
  mode: "ct_prep",
  retrieval: "bm25",
};

export function studyModeLabel(mode: string) {
  return modes[mode as keyof typeof modes]?.label ?? mode;
}

export const savedPlansQuery = queryOptions({
  queryKey: ["ct", "plans", "list"],
  queryFn: ({ signal }) => listPlans(signal),
});

export function ctPlanQuery(id: string) {
  return queryOptions({
    queryKey: ["ct", "plans", "detail", id],
    queryFn: ({ signal }) => getPlan(id, signal),
  });
}

export function ctPlanPath(id: string, courseId?: string) {
  return `/ct/plans/${encodeURIComponent(id)}${courseId ? "?" + new URLSearchParams({ course: courseId }) : ""}`;
}

// The CT response does not persist library provenance. Record only successful
// library generations, so a document URL alone cannot assign a source to a plan.
function sourceKey(planId: string) {
  return `slidepilot.ct.source.${planId}`;
}

export function savePlanSource(planId: string, selection: LibrarySelection) {
  writePreference(sourceKey(planId), JSON.stringify(selection));
}

export function getPlanSource(planId: string): LibrarySelection | null {
  try {
    const source: unknown = JSON.parse(
      readPreference(sourceKey(planId)) ?? "null",
    );
    return source &&
      typeof source === "object" &&
      "courseId" in source &&
      typeof source.courseId === "string" &&
      "documentId" in source &&
      typeof source.documentId === "string"
      ? { courseId: source.courseId, documentId: source.documentId }
      : null;
  } catch {
    return null;
  }
}

export function forgetPlanSource(planId: string) {
  try {
    window.localStorage.removeItem(sourceKey(planId));
  } catch {
    // The plan is already deleted on the server.
  }
}

export function firstStudyPhase(plan: StudyPlanResponse) {
  return plan.phases.find((phase) => !phase.completed) ?? plan.phases[0];
}

export function slideLabel(numbers: number[]) {
  if (numbers.length === 0) return "No slides";
  const ranges: { start: number; end: number }[] = [];
  for (const number of numbers) {
    const last = ranges.at(-1);
    if (last?.end === number - 1) last.end = number;
    else ranges.push({ start: number, end: number });
  }
  const reference = ranges
    .map(({ start, end }) =>
      start === end ? String(start) : `${start}–${end}`,
    )
    .join(", ");
  return `${numbers.length === 1 ? "Slide" : "Slides"} ${reference}`;
}
