import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import type { Source } from "@/api/exams";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { DocumentInspector } from "@/features/documents/DocumentInspector";
import { documentQuery, documentsQuery } from "@/features/documents/queries";
import { ExamLoading } from "./ExamUi";

export function EvidenceDocument({
  course,
  source,
}: {
  course: string;
  source: Source;
}) {
  const document = useQuery(
    documentQuery({ courseId: course, documentId: source.document_id }),
  );
  if (document.isPending)
    return <ExamLoading label="Loading source document" />;
  if (document.isError)
    return (
      <RequestError
        message={document.error.message}
        retry={() => void document.refetch()}
      />
    );
  const page = document.data.format === "pdf" ? source.page : 1;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="text-sm font-medium wrap-anywhere">
        {document.data.filename}
        {document.data.format === "pdf" ? ` · Physical page ${page}` : ""}
      </div>
      {source.quote && (
        <blockquote className="border-l-2 pl-3 text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
          {source.quote}
        </blockquote>
      )}
      <DocumentInspector
        key={source.document_id + ":" + page}
        document={document.data}
        startPage={page}
        showCtAction={false}
      />
    </div>
  );
}

export function SourceEvidence({
  course,
  sources,
  label = "Source",
}: {
  course: string;
  sources: Source[];
  label?: string;
}) {
  const [active, setActive] = useState<Source>();
  const docs = useQuery({
    ...documentsQuery(course),
    enabled: sources.length > 0,
    refetchInterval: false,
  });
  if (!sources.length) return null;
  const unique = [
    ...new Map(
      sources.map((source) => [
        [
          source.document_id,
          source.page,
          source.first_line,
          source.last_line,
        ].join(":"),
        source,
      ]),
    ).values(),
  ];
  return (
    <>
      <ul className="flex flex-wrap gap-1.5">
        {unique.map((source) => {
          const doc = docs.data?.find((item) => item.id === source.document_id);
          const location =
            doc?.format === "pdf"
              ? ` · p. ${source.page}`
              : source.first_line
                ? ` · line ${source.first_line}`
                : "";
          return (
            <li
              key={[
                source.document_id,
                source.page,
                source.first_line,
                source.last_line,
              ].join(":")}
              className="max-w-full"
            >
              <Button
                size="sm"
                variant="outline"
                className="max-w-full"
                onClick={() => setActive(source)}
              >
                <FileText data-icon="inline-start" />
                <span className="truncate">
                  {label} · {doc?.filename ?? "Document"}
                  {location}
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
      <Sheet
        open={Boolean(active)}
        onOpenChange={(open) => {
          if (!open) setActive(undefined);
        }}
      >
        <SheetContent className="w-full gap-0 sm:max-w-xl">
          <SheetHeader className="border-b pr-10">
            <SheetTitle>Source evidence</SheetTitle>
            <SheetDescription>
              Original document and extracted text
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {active && <EvidenceDocument course={course} source={active} />}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
