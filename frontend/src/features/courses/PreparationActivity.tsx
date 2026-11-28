import { useQuery } from "@tanstack/react-query";
import { listRuns } from "@/api/exams";
import { listRoadmaps } from "@/api/preparation";
import { listSessions } from "@/api/simulation";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Skeleton } from "@/components/ui/skeleton";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function PreparationActivity({ courseId }: { courseId: string }) {
  const analyses = useQuery({
    queryKey: ["courses", courseId, "analyses"],
    queryFn: () => listRuns(courseId),
  });
  const roadmaps = useQuery({
    queryKey: ["courses", courseId, "roadmaps"],
    queryFn: () => listRoadmaps(courseId),
  });
  const sessions = useQuery({
    queryKey: ["courses", courseId, "exam-sessions"],
    queryFn: () => listSessions(courseId),
  });
  const error = analyses.error ?? roadmaps.error ?? sessions.error;
  const pending =
    analyses.isPending || roadmaps.isPending || sessions.isPending;
  const activity = [
    ...(analyses.data ?? []).map((run) => ({
      key: "analysis-" + run.id,
      label: "Syllabus analysis",
      status: run.status,
      date: run.created_at,
    })),
    ...(roadmaps.data ?? []).map((roadmap) => ({
      key: "roadmap-" + roadmap.id,
      label: "Study roadmap",
      status: `Revision ${roadmap.number}`,
      date: roadmap.created_at,
    })),
    ...(sessions.data ?? []).map((session) => ({
      key: "session-" + session.id,
      label: session.title,
      status: session.status.replaceAll("_", " "),
      date: session.completed_at ?? session.started_at,
    })),
  ]
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 4);

  return (
    <section
      aria-labelledby="activity-heading"
      className="flex min-w-0 flex-col gap-2"
    >
      <h2 id="activity-heading" className="font-semibold">
        Preparation activity
      </h2>
      {error && (
        <RequestError
          message="Some preparation activity could not be loaded."
          retry={() => {
            if (analyses.isError) void analyses.refetch();
            if (roadmaps.isError) void roadmaps.refetch();
            if (sessions.isError) void sessions.refetch();
          }}
        />
      )}
      {pending && (
        <Skeleton
          role="status"
          aria-label="Loading preparation activity"
          className="h-12 w-full"
        />
      )}
      {!pending && !error && activity.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No saved preparation activity for this course yet.
        </p>
      )}
      {activity.length > 0 && (
        <ul className="divide-y border-y">
          {activity.map((item) => (
            <li
              key={item.key}
              className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium wrap-anywhere">{item.label}</span>
                <span className="text-xs text-muted-foreground first-letter:uppercase">
                  {item.status}
                </span>
              </span>
              <time
                dateTime={item.date}
                className="text-xs text-muted-foreground tabular-nums"
              >
                {dateFormat.format(new Date(item.date))}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
