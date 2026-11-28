import { BookOpen, Library } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link, useOutletContext, useParams } from "react-router";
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
import { CourseMaterials } from "@/features/courses/CourseMaterials";
import { CourseOverview } from "@/features/courses/CourseOverview";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";
import { documentsQuery } from "@/features/documents/queries";

function CoursesLink() {
  return (
    <Button size="sm" variant="outline" asChild>
      <Link to="/courses">Open My Courses</Link>
    </Button>
  );
}

function CoursePreparation({ course }: { course: Course }) {
  const { data, error, isPending, refetch } = useQuery(
    documentsQuery(course.id),
  );
  const library = coursePath(course.id, "documents");
  if (isPending)
    return (
      <Skeleton
        role="status"
        aria-label="Loading course materials"
        className="h-24 w-full"
      />
    );
  if (error)
    return (
      <RequestError message={error.message} retry={() => void refetch()} />
    );

  const hasReadySyllabus = data.some(
    (item) => item.role === "syllabus" && item.status === "ready",
  );
  return (
    <section className="flex flex-col gap-3" aria-labelledby="final-materials">
      <h2 id="final-materials" className="font-semibold">
        Available study materials
      </h2>
      {!hasReadySyllabus && (
        <p className="text-sm text-muted-foreground">
          Add a syllabus with extractable text to prepare for analysis.
        </p>
      )}
      <CourseMaterials course={course} documents={data} />
      <Button size="sm" variant="outline" asChild className="self-start">
        <Link to={library}>Manage documents</Link>
      </Button>
    </section>
  );
}

export function PreparationPage() {
  const { course, coursesPending, coursesError, refreshCourses } =
    useOutletContext<WorkspaceContext>();
  const { icon, label } = workspaceNav[2];

  return (
    <section className="flex max-w-4xl flex-col gap-4 px-4 py-5 sm:px-6">
      <h1 className="text-xl font-semibold tracking-tight">{label}</h1>
      {coursesPending ? (
        <Skeleton
          role="status"
          aria-label="Loading course"
          className="h-12 w-full"
        />
      ) : course ? (
        <CoursePreparation course={course} />
      ) : coursesError ? (
        <RequestError message={coursesError.message} retry={refreshCourses} />
      ) : (
        <WorkspaceState
          icon={icon}
          title="Choose a course"
          description="Open a course to access its study materials."
          action={<CoursesLink />}
        />
      )}
    </section>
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

  if (section.id === "overview")
    return <CourseOverview key={course.id} course={course} />;
  if (section.id === "documents")
    return <DocumentLibrary key={course.id} course={course} />;

  return (
    <section className="flex flex-col gap-4 px-4 py-5 sm:px-6">
      <h1 className="text-xl font-semibold tracking-tight">{section.label}</h1>
      <WorkspaceState
        icon={section.icon}
        title="This screen is being rebuilt"
      />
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
