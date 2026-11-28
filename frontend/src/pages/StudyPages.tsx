import { BookOpen, Library } from "lucide-react";
import { lazy } from "react";
import { Link, useOutletContext, useParams } from "react-router";
import type { WorkspaceContext } from "@/components/layout/WorkspaceLayout";
import { courseSections, workspaceNav } from "@/components/layout/navigation";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CourseOverview } from "@/features/courses/CourseOverview";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";

function CoursesLink() {
  return (
    <Button size="sm" variant="outline" asChild>
      <Link to="/courses">Open My Courses</Link>
    </Button>
  );
}

const FinalOverview = lazy(() =>
  import("@/features/final-exam/FinalOverview").then(({ FinalOverview }) => ({
    default: FinalOverview,
  })),
);
const Intelligence = lazy(() =>
  import("@/features/final-exam/Intelligence").then(({ Intelligence }) => ({
    default: Intelligence,
  })),
);
const QuestionBank = lazy(() =>
  import("@/features/question-bank/QuestionBank").then(({ QuestionBank }) => ({
    default: QuestionBank,
  })),
);
const RoadmapWorkspace = lazy(() =>
  import("@/features/roadmap/RoadmapWorkspace").then(
    ({ RoadmapWorkspace }) => ({ default: RoadmapWorkspace }),
  ),
);
const PracticeWorkspace = lazy(() =>
  import("@/features/exam-practice/PracticeWorkspace").then(
    ({ PracticeWorkspace }) => ({ default: PracticeWorkspace }),
  ),
);

const sections = {
  intelligence: Intelligence,
  questions: QuestionBank,
  roadmap: RoadmapWorkspace,
  practice: PracticeWorkspace,
};

export function PreparationPage() {
  const { course, coursesPending, coursesError, refreshCourses } =
    useOutletContext<WorkspaceContext>();
  const { icon, label } = workspaceNav[2];
  if (course) return <FinalOverview key={course.id} course={course} />;

  return (
    <section className="flex max-w-4xl flex-col gap-4 px-4 py-5 sm:px-6">
      <h1 className="text-xl font-semibold tracking-tight">{label}</h1>
      {coursesPending ? (
        <Skeleton
          role="status"
          aria-label="Loading course"
          className="h-12 w-full"
        />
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

  const Workspace = sections[section.id];
  return (
    <section
      className="flex w-full max-w-6xl min-w-0 flex-col gap-4 px-4 py-5 sm:px-6"
      key={course.id + section.id}
    >
      <Workspace course={course.id} />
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
