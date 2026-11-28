import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, BookOpen, FileText, History } from "lucide-react";
import { useForm } from "react-hook-form";
import {
  Link,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from "react-router";
import { generatePlan } from "@/api/client";
import {
  ctDocumentUrl,
  generateCoursePlan,
  type Course,
  type CourseDocument,
  type LibrarySelection,
} from "@/api/courses";
import type { WorkspaceContext } from "@/components/layout/WorkspaceLayout";
import { coursePath } from "@/components/layout/navigation";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canUseInCt } from "@/features/documents/document-model";
import { DocumentStatus } from "@/features/documents/DocumentStatus";
import { documentQuery, documentsQuery } from "@/features/documents/queries";
import {
  ctPlanPath,
  ctPlanQuery,
  defaults,
  savePlanSource,
  savedPlansQuery,
  settingsSchema,
  type StudySettings,
} from "./model";
import { StudySettingsFields } from "./StudySettingsFields";

function LectureList({ course }: { course: Course }) {
  const documents = useQuery(documentsQuery(course.id));
  if (documents.isPending)
    return (
      <Skeleton
        role="status"
        aria-label="Loading course materials"
        className="h-16 w-full"
      />
    );
  if (documents.isError)
    return (
      <RequestError
        message={documents.error.message}
        retry={() => void documents.refetch()}
      />
    );
  const ready = documents.data.filter(canUseInCt);
  if (!ready.length)
    return (
      <WorkspaceState
        icon={BookOpen}
        title="No lecture materials ready"
        description="Add a lecture or supporting file and wait for text extraction."
        action={
          <Button size="sm" variant="outline" asChild>
            <Link to={coursePath(course.id, "documents")}>
              Open document library
            </Link>
          </Button>
        }
      />
    );
  return (
    <section aria-labelledby="ct-materials" className="space-y-2">
      <h2 id="ct-materials" className="font-semibold">
        Choose lecture material
      </h2>
      <ul className="divide-y rounded-md border">
        {ready.map((document) => (
          <li key={document.id}>
            <Link
              className="flex min-h-10 items-center gap-2 px-3 font-medium hover:bg-muted"
              to={ctDocumentUrl({
                courseId: course.id,
                documentId: document.id,
              })}
            >
              <FileText
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {document.filename}
              </span>
              <ArrowRight
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SelectedDocument({
  selection,
  document,
}: {
  selection: LibrarySelection;
  document: ReturnType<typeof useQuery<CourseDocument>>;
}) {
  return (
    <div className="flex flex-col gap-3">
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
        <section className="space-y-2">
          <h2 className="font-semibold">
            {canUseInCt(document.data)
              ? "Selected lecture material"
              : "Document unavailable for CT Preparation"}
          </h2>
          <div className="flex min-h-10 flex-wrap items-center gap-2 rounded-md border px-3 py-2">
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
          <Link
            to={
              coursePath(selection.courseId, "documents") +
              "?" +
              new URLSearchParams({ document: selection.documentId })
            }
          >
            Back to course documents
          </Link>
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <Link
            to={"/ct?" + new URLSearchParams({ course: selection.courseId })}
          >
            Choose another document
          </Link>
        </Button>
      </div>
    </div>
  );
}

function validateFile(file: File | null) {
  if (!file) return "Choose a lecture file or use the sample.";
  if (!/\.(pdf|md|markdown|txt)$/i.test(file.name))
    return "Choose a PDF, Markdown or plain-text file.";
  if (!file.size) return "The selected file is empty.";
  if (file.size > 15 * 1024 * 1024)
    return "Choose a file no larger than 15 MiB.";
  return null;
}

type GenerationSource =
  { file: File } | { sampleId: string } | { selection: LibrarySelection };

export function CtSetup() {
  const [params] = useSearchParams();
  const workspace = useOutletContext<WorkspaceContext>();
  const documentId = params.get("document");
  const courseId = params.get("course") ?? workspace.course?.id;
  return (
    <CtSetupForm
      workspace={workspace}
      courseId={courseId}
      documentId={documentId}
      initialSource={params.has("course") ? "library" : "upload"}
    />
  );
}

function CtSetupForm({
  workspace,
  courseId,
  documentId,
  initialSource,
}: {
  workspace: WorkspaceContext;
  courseId?: string;
  documentId: string | null;
  initialSource: string;
}) {
  const [sourceTab, setSourceTab] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [sample, setSample] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [syllabusText, setSyllabusText] = useState("");
  const tab = documentId ? "library" : (sourceTab ?? initialSource);
  const selection = courseId && documentId ? { courseId, documentId } : null;
  const selected = useQuery({
    ...documentQuery(selection ?? { courseId: "", documentId: "" }),
    enabled: tab === "library" && Boolean(selection),
  });
  const ready = selected.data && canUseInCt(selected.data);
  const form = useForm<StudySettings>({
    defaultValues: defaults,
    resolver: zodResolver(settingsSchema),
  });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const generation = useMutation({
    mutationFn: ({
      source,
      settings,
    }: {
      source: GenerationSource;
      settings: StudySettings;
    }) =>
      "selection" in source
        ? generateCoursePlan(source.selection, {
            syllabus_text: syllabusText,
            available_minutes: settings.minutes,
            study_mode: settings.mode,
            retrieval_strategy: settings.retrieval,
          })
        : generatePlan({
            ...source,
            syllabusText,
            availableMinutes: settings.minutes,
            studyMode: settings.mode,
            retrievalStrategy: settings.retrieval,
          }),
    onSuccess: (plan, { source }) => {
      if ("selection" in source) savePlanSource(plan.id, source.selection);
      queryClient.setQueryData(ctPlanQuery(plan.id).queryKey, plan);
      void queryClient.invalidateQueries({
        queryKey: savedPlansQuery.queryKey,
      });
      return navigate(ctPlanPath(plan.id, courseId), {
        state:
          "selection" in source ? { ctSource: source.selection } : undefined,
      });
    },
  });

  function submit(settings: StudySettings) {
    if (generation.isPending) return;
    if (tab === "library") {
      if (selection && ready)
        generation.mutate({ source: { selection }, settings });
      return;
    }
    if (sample) {
      generation.mutate({
        source: { sampleId: "adversarial_search_demo" },
        settings,
      });
      return;
    }
    const error = validateFile(file);
    setFileError(error);
    if (!error && file) generation.mutate({ source: { file }, settings });
  }

  function changeTab(value: string) {
    setSourceTab(value);
    generation.reset();
    if (documentId)
      void navigate(
        "/ct" +
          (courseId ? "?" + new URLSearchParams({ course: courseId }) : ""),
      );
  }

  return (
    <section className="flex max-w-4xl flex-col gap-5 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <h1 className="text-xl font-semibold tracking-tight">CT Preparation</h1>
        <Button variant="outline" size="sm" asChild>
          <Link
            to={
              "/ct/plans" +
              (courseId ? "?" + new URLSearchParams({ course: courseId }) : "")
            }
          >
            <History data-icon="inline-start" /> Saved plans
          </Link>
        </Button>
      </header>
      <form
        noValidate
        onSubmit={(event) => void form.handleSubmit(submit)(event)}
        className="w-full max-w-xl space-y-5"
      >
        <Tabs value={tab} onValueChange={changeTab} className="gap-3">
          <TabsList aria-label="Lecture source">
            <TabsTrigger value="upload" disabled={generation.isPending}>
              Upload lecture
            </TabsTrigger>
            <TabsTrigger value="library" disabled={generation.isPending}>
              Course library
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="upload"
            forceMount
            className="data-[state=inactive]:hidden"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="ct-file">Lecture file</Label>
              <Input
                ref={fileInput}
                id="ct-file"
                type="file"
                className="cursor-pointer file:mr-2.5 file:cursor-pointer file:border-r file:border-input file:pr-2.5"
                accept=".pdf,.md,.markdown,.txt"
                disabled={generation.isPending}
                aria-invalid={Boolean(fileError)}
                aria-describedby="ct-file-note"
                onChange={(event) => {
                  const next = event.target.files?.[0] ?? null;
                  setFile(next);
                  setSample(false);
                  setFileError(next ? validateFile(next) : null);
                  generation.reset();
                }}
              />
              <p id="ct-file-note" className="text-xs text-muted-foreground">
                PDF with extractable text, Markdown or plain text. Up to 15 MiB.
              </p>
              {fileError && (
                <p role="alert" className="text-sm text-destructive">
                  {fileError}
                </p>
              )}
              <div>
                <Button
                  type="button"
                  variant={sample ? "secondary" : "ghost"}
                  size="sm"
                  aria-pressed={sample}
                  disabled={generation.isPending}
                  onClick={() => {
                    setSample(!sample);
                    if (!sample) {
                      setFile(null);
                      if (fileInput.current) fileInput.current.value = "";
                    }
                    setFileError(null);
                    generation.reset();
                  }}
                >
                  {sample ? "Sample deck selected" : "Use sample deck"}
                </Button>
              </div>
            </div>
          </TabsContent>
          <TabsContent value="library">
            {selection ? (
              <SelectedDocument selection={selection} document={selected} />
            ) : workspace.coursesPending ? (
              <Skeleton
                role="status"
                aria-label="Loading course"
                className="h-12 w-full"
              />
            ) : workspace.course ? (
              <LectureList course={workspace.course} />
            ) : workspace.coursesError ? (
              <RequestError
                message={workspace.coursesError.message}
                retry={workspace.refreshCourses}
              />
            ) : (
              <WorkspaceState
                icon={BookOpen}
                title="Choose a course"
                description="Open a course to choose lecture material from its library."
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/courses">Open My Courses</Link>
                  </Button>
                }
              />
            )}
          </TabsContent>
        </Tabs>
        {(tab === "upload" || ready) && (
          <div className="space-y-4 border-t pt-4">
            <h2 className="font-semibold">Study configuration</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ct-syllabus">
                Syllabus or examination scope{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  Optional
                </span>
              </Label>
              <textarea
                id="ct-syllabus"
                rows={3}
                placeholder="Paste the topics covered in your assessment"
                value={syllabusText}
                onChange={(event) => setSyllabusText(event.target.value)}
                disabled={generation.isPending}
                className="w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50"
              />
            </div>
            <StudySettingsFields form={form} disabled={generation.isPending} />
            {generation.isError && (
              <RequestError
                message={generation.error.message}
                retry={() => void form.handleSubmit(submit)()}
              />
            )}
            <Button type="submit" disabled={generation.isPending}>
              {generation.isPending ? (
                <>
                  <Spinner aria-hidden="true" data-icon="inline-start" />{" "}
                  Generating study plan…
                </>
              ) : (
                <>
                  Generate study plan <ArrowRight data-icon="inline-end" />
                </>
              )}
            </Button>
            {generation.isPending && (
              <p role="status" className="text-sm text-muted-foreground">
                Your study plan is being generated.
              </p>
            )}
          </div>
        )}
      </form>
    </section>
  );
}
