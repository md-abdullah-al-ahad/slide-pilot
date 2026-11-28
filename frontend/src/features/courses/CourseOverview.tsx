import { useQuery } from "@tanstack/react-query";
import { ArrowRight, FileText } from "lucide-react";
import { Link } from "react-router";
import type { Course } from "@/api/courses";
import { coursePath } from "@/components/layout/navigation";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { canUseInCt, isExtracting } from "@/features/documents/document-model";
import { DocumentStatus } from "@/features/documents/DocumentStatus";
import { documentsQuery } from "@/features/documents/queries";
import { UploadDocumentsDialog } from "@/features/documents/UploadDocumentsDialog";
import { CourseMaterials, PreparationLinks } from "./CourseMaterials";
import { PreparationActivity } from "./PreparationActivity";

export function CourseOverview({ course }: { course: Course }) {
  const { data, error, isPending, refetch } = useQuery(
    documentsQuery(course.id),
  );
  const documentPath = coursePath(course.id, "documents");
  const extracting = data?.some((document) => isExtracting(document.status));
  const hasReadySyllabus = data?.some(
    (document) => document.role === "syllabus" && document.status === "ready",
  );
  const hasCtMaterial = data?.some(canUseInCt);
  const recent = data?.slice(0, 5) ?? [];
  const nextAction = extracting
    ? { label: "Track extraction", to: documentPath }
    : hasReadySyllabus
      ? {
          label: "Open Final Exam Preparation",
          to: `/final?course=${encodeURIComponent(course.id)}`,
        }
      : hasCtMaterial
        ? {
            label: "Open CT Preparation",
            to: `/ct?course=${encodeURIComponent(course.id)}`,
          }
        : data?.length
          ? { label: "Review documents", to: documentPath }
          : undefined;

  return (
    <section className="flex min-w-0 flex-col gap-5 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 text-xl font-semibold tracking-tight wrap-anywhere">
          {course.name}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <UploadDocumentsDialog
            courseId={course.id}
            variant={nextAction ? "outline" : "default"}
          />
          {nextAction && (
            <Button size="sm" asChild>
              <Link to={nextAction.to}>{nextAction.label}</Link>
            </Button>
          )}
        </div>
      </header>
      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.65fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <section
            className="flex min-w-0 flex-col gap-2"
            aria-labelledby="materials-heading"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="materials-heading" className="font-semibold">
                Study materials
              </h2>
              {nextAction?.to !== documentPath && (
                <Button variant="ghost" size="sm" asChild>
                  <Link to={documentPath}>
                    Open library <ArrowRight data-icon="inline-end" />
                  </Link>
                </Button>
              )}
            </div>
            {isPending && (
              <Skeleton
                role="status"
                aria-label="Loading study materials"
                className="h-36 w-full"
              />
            )}
            {error && (
              <RequestError
                message={error.message}
                retry={() => void refetch()}
              />
            )}
            {data && (
              <>
                {data.length === 0 && (
                  <p className="pb-1 text-sm text-muted-foreground">
                    Upload your first document to get started.
                  </p>
                )}
                <CourseMaterials course={course} documents={data} />
              </>
            )}
          </section>
          {recent.length > 0 && (
            <section
              className="flex min-w-0 flex-col gap-2"
              aria-labelledby="recent-documents"
            >
              <h2 id="recent-documents" className="font-semibold">
                Recent documents
              </h2>
              {extracting && (
                <p className="text-xs text-muted-foreground" role="status">
                  Document extraction is active.
                </p>
              )}
              <ul className="divide-y rounded-md border">
                {recent.map((document) => (
                  <li key={document.id}>
                    <Link
                      to={
                        documentPath +
                        "?document=" +
                        encodeURIComponent(document.id)
                      }
                      className="flex min-h-10 min-w-0 items-center gap-2.5 px-3 hover:bg-muted"
                    >
                      <FileText
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span
                        className="min-w-0 flex-1 truncate font-medium"
                        title={document.filename}
                      >
                        {document.filename}
                      </span>
                      <DocumentStatus status={document.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <section
            className="flex min-w-0 flex-col gap-2"
            aria-labelledby="preparation-heading"
          >
            <h2 id="preparation-heading" className="font-semibold">
              Preparation
            </h2>
            <PreparationLinks
              course={course}
              hasCtMaterial={hasCtMaterial}
              hasReadySyllabus={hasReadySyllabus}
            />
          </section>
          <PreparationActivity courseId={course.id} />
        </div>
      </div>
    </section>
  );
}
