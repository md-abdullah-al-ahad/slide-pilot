import { ArrowUpRight, BookOpen, Library } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router";
import type { Course } from "@/api/courses";
import type { WorkspaceContext } from "@/components/layout/WorkspaceLayout";
import {
  coursePath,
  courseSections,
  workspaceNav,
} from "@/components/layout/navigation";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { documentsQuery } from "@/features/courses/queries";

function CoursesLink() {
  return (
    <Button size="sm" variant="outline" asChild>
      <Link to="/courses">Open My Courses</Link>
    </Button>
  );
}

export function PreparationPage({ mode }: { mode: "ct" | "final" }) {
  const { course, coursesPending } = useOutletContext<WorkspaceContext>();
  const [params] = useSearchParams();
  const { icon, label } = workspaceNav[mode === "ct" ? 1 : 2];
  return (
    <section className="px-4 py-5 sm:px-6">
      <h1 className="text-xl font-semibold tracking-tight">{label}</h1>
      <WorkspaceState
        icon={icon}
        title={mode === "ct" ? "Lecture planner" : "Prepare by course"}
        description={
          mode === "ct"
            ? "The lecture planning screen is being rebuilt."
            : course
              ? "Open the course workspace to see its documents and preparation sections."
              : "Choose a course to open its examination preparation workspace."
        }
        action={
          mode === "final" ? (
            course ? (
              <Button size="sm" asChild>
                <Link to={coursePath(course.id)}>Open course workspace</Link>
              </Button>
            ) : coursesPending ? undefined : (
              <CoursesLink />
            )
          ) : params.get("document") && course ? (
            <Button size="sm" variant="outline" asChild>
              <Link to={coursePath(course.id, "documents")}>
                Back to course documents
              </Link>
            </Button>
          ) : undefined
        }
      />
    </section>
  );
}

function CourseOverview({ course }: { course: Course }) {
  const documents = useQuery(documentsQuery(course.id));

  return (
    <>
      {documents.isError && (
        <RequestError
          message={documents.error.message}
          retry={() => {
            void documents.refetch();
          }}
        />
      )}
      <ul className="divide-y rounded-md border" aria-label="Course sections">
        {courseSections.slice(1).map(({ id, label, icon: Icon }) => (
          <li key={id}>
            <Link
              to={coursePath(course.id, id)}
              className="flex min-h-10 items-center gap-2.5 px-3 hover:bg-muted"
            >
              <Icon
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="flex-1 text-[13px] font-medium">{label}</span>
              {id === "documents" &&
                (documents.isPending ? (
                  <Skeleton className="h-3 w-6" />
                ) : (
                  documents.data && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {documents.data.length}
                    </span>
                  )
                ))}
              <ArrowUpRight
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function CoursePage() {
  const { section: sectionId = "overview" } = useParams();
  const { course, coursesPending, coursesError, refreshCourses } =
    useOutletContext<WorkspaceContext>();
  const section = courseSections.find((item) => item.id === sectionId);
  if (!section) return <NotFoundPage />;

  if (coursesPending) {
    return (
      <div className="p-6">
        <Skeleton
          role="status"
          aria-label="Loading course"
          className="h-8 w-40"
        />
      </div>
    );
  }
  if (!course) {
    return coursesError ? (
      <div className="p-6">
        <RequestError message={coursesError.message} retry={refreshCourses} />
      </div>
    ) : (
      <WorkspaceState
        icon={Library}
        title="Course unavailable"
        description="Choose a course from your workspace."
        action={<CoursesLink />}
      />
    );
  }

  return (
    <section className="flex flex-col gap-4 px-4 py-5 sm:px-6">
      <h1 className="text-xl font-semibold tracking-tight wrap-anywhere">
        {section.id === "overview" ? course.name : section.label}
      </h1>
      {section.id === "overview" ? (
        <CourseOverview key={course.id} course={course} />
      ) : (
        <WorkspaceState
          icon={section.icon}
          title="This screen is being rebuilt"
        />
      )}
    </section>
  );
}

export function NotFoundPage() {
  return (
    <WorkspaceState
      icon={BookOpen}
      title="Page not found"
      action={<CoursesLink />}
    />
  );
}
