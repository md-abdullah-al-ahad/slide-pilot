import { BookOpen, FileText, Library } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router";
import { ctDocumentUrl, type Course } from "@/api/courses";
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
import { canUseInCt } from "@/features/documents/document-model";
import { DocumentStatus } from "@/features/documents/DocumentStatus";
import { documentQuery, documentsQuery } from "@/features/documents/queries";

function CoursesLink() {
  return (
    <Button size="sm" variant="outline" asChild>
      <Link to="/courses">Open My Courses</Link>
    </Button>
  );
}

function SelectedCtDocument({
  course,
  documentId,
}: {
  course: Course;
  documentId: string;
}) {
  const document = useQuery(documentQuery({ courseId: course.id, documentId }));
  const library = coursePath(course.id, "documents");
  return (
    <>
      {document.isPending ? (
        <Skeleton
          role="status"
          aria-label="Loading selected document"
          className="h-12 w-full"
        />
      ) : document.isError ? (
        <RequestError
          message={document.error.message}
          retry={() => void document.refetch()}
        />
      ) : (
        <section
          className="flex flex-col gap-2"
          aria-labelledby="selected-source"
        >
          <h2 id="selected-source" className="font-semibold">
            {canUseInCt(document.data)
              ? "Selected lecture material"
              : "Document unavailable for CT Preparation"}
          </h2>
          <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
            <FileText
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 font-medium wrap-anywhere">
              {document.data.filename}
            </span>
            <DocumentStatus status={document.data.status} />
          </div>
          {!canUseInCt(document.data) && (
            <p className="text-sm text-muted-foreground">
              Select a lecture or supporting file with extracted text.
            </p>
          )}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" asChild>
          <Link to={library + "?document=" + encodeURIComponent(documentId)}>
            Back to course documents
          </Link>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to={`/ct?course=${encodeURIComponent(course.id)}`}>
            Choose another document
          </Link>
        </Button>
      </div>
    </>
  );
}

function CoursePreparation({
  course,
  mode,
}: {
  course: Course;
  mode: "ct" | "final";
}) {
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

  if (mode === "final") {
    const hasReadySyllabus = data.some(
      (item) => item.role === "syllabus" && item.status === "ready",
    );
    return (
      <section
        className="flex flex-col gap-3"
        aria-labelledby="final-materials"
      >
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

  const ready = data.filter(canUseInCt);
  if (!ready.length) {
    return (
      <WorkspaceState
        icon={BookOpen}
        title="No lecture materials ready"
        description="Upload a lecture or supporting file, then wait for text extraction."
        action={
          <Button size="sm" variant="outline" asChild>
            <Link to={library}>Open document library</Link>
          </Button>
        }
      />
    );
  }
  return (
    <section className="flex flex-col gap-2" aria-labelledby="ct-materials">
      <h2 id="ct-materials" className="font-semibold">
        Choose lecture material
      </h2>
      <ul className="divide-y rounded-md border">
        {ready.map((item) => (
          <li key={item.id}>
            <Link
              to={ctDocumentUrl({ courseId: course.id, documentId: item.id })}
              className="flex min-h-10 items-center gap-2 px-3 font-medium hover:bg-muted"
            >
              <FileText
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="wrap-anywhere">{item.filename}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PreparationPage({ mode }: { mode: "ct" | "final" }) {
  const { course, coursesPending, coursesError, refreshCourses } =
    useOutletContext<WorkspaceContext>();
  const [params] = useSearchParams();
  const { icon, label } = workspaceNav[mode === "ct" ? 1 : 2];
  const documentId = mode === "ct" ? params.get("document") : null;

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
        documentId ? (
          <SelectedCtDocument course={course} documentId={documentId} />
        ) : (
          <CoursePreparation course={course} mode={mode} />
        )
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
