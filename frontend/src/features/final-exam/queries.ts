import { queryOptions } from "@tanstack/react-query";
import { getAnalysis, getRun, listRuns, type Run } from "@/api/exams";
import { listRoadmaps, readRoadmap } from "@/api/preparation";
import { getSession, listSessions } from "@/api/simulation";

export const running = (run: Run | undefined) =>
  run?.status === "queued" || run?.status === "processing";
export const runsQuery = (course: string) =>
  queryOptions({
    queryKey: ["exams", course, "runs"],
    queryFn: () => listRuns(course),
    refetchInterval: ({ state }) => (state.data?.some(running) ? 1500 : false),
  });
export const runQuery = (course: string, id: string) =>
  queryOptions({
    queryKey: ["exams", course, "run", id],
    queryFn: () => getRun(course, id),
    refetchInterval: ({ state }) => (running(state.data) ? 1000 : false),
  });
export const analysisQuery = (course: string, id: string) =>
  queryOptions({
    queryKey: ["exams", course, "analysis", id],
    queryFn: () => getAnalysis(course, id),
    staleTime: Infinity,
  });
export const roadmapsQuery = (course: string) =>
  queryOptions({
    queryKey: ["roadmaps", course, "list"],
    queryFn: () => listRoadmaps(course),
  });
export const roadmapQuery = (course: string, id: string) =>
  queryOptions({
    queryKey: ["roadmaps", course, "revision", id],
    queryFn: () => readRoadmap(course, id),
  });
export const sessionsQuery = (course: string) =>
  queryOptions({
    queryKey: ["simulations", course, "sessions"],
    queryFn: () => listSessions(course),
  });
export const sessionQuery = (course: string, id: string) =>
  queryOptions({
    queryKey: ["simulations", course, "session", id],
    queryFn: () => getSession(course, id),
    refetchInterval: ({ state }) =>
      state.data?.status === "in_progress" &&
      state.data.remaining_seconds !== null
        ? 10000
        : false,
  });
