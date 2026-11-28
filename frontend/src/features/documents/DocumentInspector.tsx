import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
} from "lucide-react";
import { Link } from "react-router";
import {
  ctDocumentUrl,
  originalDocumentUrl,
  type CourseDocument,
} from "@/api/courses";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canUseInCt, formats, isExtracting, roles } from "./document-model";
import { DocumentStatus } from "./DocumentStatus";
import { originalTextQuery, pagesQuery } from "./queries";

function SourceText({ text, label }: { text: string; label: string }) {
  return (
    <pre
      tabIndex={0}
      aria-label={label}
      className="max-h-[52svh] overflow-auto rounded-md border bg-muted/30 p-3 text-xs/relaxed wrap-anywhere whitespace-pre-wrap"
    >
      {text}
    </pre>
  );
}

function ExtractionWarning({ document }: { document: CourseDocument }) {
  const { status, format, page_count, text_page_count, error } = document;
  let message: string | undefined;
  if (status === "needs_ocr") {
    message =
      "No extractable text was found. This document needs OCR before it can be read as text.";
  } else if (status === "failed") {
    message = error ?? "The extraction worker could not read this file.";
  } else if (
    format === "pdf" &&
    status === "ready" &&
    text_page_count !== null &&
    page_count !== null &&
    text_page_count < page_count
  ) {
    message = `Extracted text is available on ${text_page_count} of ${page_count} physical pages. Check the original for the remaining pages.`;
  }
  if (!message) return null;
  return (
    <Alert variant={status === "failed" ? "destructive" : "default"}>
      <CircleAlert aria-hidden="true" />
      <AlertDescription>
        <p>{message}</p>
        {status === "failed" && (
          <p>Check that the original opens, or upload a readable copy.</p>
        )}
      </AlertDescription>
    </Alert>
  );
}

export function DocumentInspector({
  document,
  startPage = 1,
  showCtAction = true,
}: {
  document: CourseDocument;
  startPage?: number;
  showCtAction?: boolean;
}) {
  const isPdf = document.format === "pdf";
  const [tab, setTab] = useState(isPdf ? "original" : "extracted");
  const [selectedPage, setPage] = useState(startPage);
  const selection = { courseId: document.course_id, documentId: document.id };
  const originalUrl = originalDocumentUrl(selection);
  const pageCount = isPdf ? document.page_count : null;
  const page = Math.min(selectedPage, pageCount || 1);
  const pageUrl = isPdf ? `${originalUrl}#page=${page}` : originalUrl;
  const extracting = isExtracting(document.status);
  const pages = useQuery({
    ...pagesQuery(selection),
    enabled:
      tab === "extracted" &&
      (document.status === "ready" || document.status === "needs_ocr"),
  });
  const original = useQuery({
    ...originalTextQuery(selection),
    enabled: !isPdf && tab === "original",
  });
  const extracted = pages.data?.find((entry) => entry.number === page);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Role</dt>
          <dd>{roles[document.role]}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Status</dt>
          <dd>
            <DocumentStatus status={document.status} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Format</dt>
          <dd>{formats[document.format]}</dd>
        </div>
        {isPdf && (
          <div>
            <dt className="text-xs text-muted-foreground">Physical pages</dt>
            <dd>{pageCount ?? "Unavailable"}</dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" asChild>
          <a href={pageUrl} target="_blank" rel="noreferrer">
            Open original <ArrowUpRight data-icon="inline-end" />
          </a>
        </Button>
        {showCtAction && canUseInCt(document) && (
          <Button size="sm" asChild>
            <Link to={ctDocumentUrl(selection)}>Use in CT Preparation</Link>
          </Button>
        )}
      </div>
      <ExtractionWarning document={document} />

      <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-3">
        <TabsList aria-label="Document preview">
          <TabsTrigger value="original">Original</TabsTrigger>
          <TabsTrigger value="extracted">Extracted text</TabsTrigger>
        </TabsList>
        {pageCount !== null && pageCount > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="physical-page"
              className="text-xs text-muted-foreground"
            >
              Physical page
            </label>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Previous physical page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </Button>
            <select
              id="physical-page"
              className="rounded-md border border-input bg-background px-2 py-1 text-sm"
              value={page}
              onChange={(event) => setPage(Number(event.target.value))}
            >
              {Array.from({ length: pageCount }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  {index + 1}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              of {pageCount}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Next physical page"
              disabled={page >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
        <TabsContent value="original">
          {isPdf ? (
            <iframe
              key={page}
              src={pageUrl}
              title={`Original PDF: ${document.filename}`}
              className="h-[55svh] min-h-56 w-full rounded-md border bg-muted/30"
            />
          ) : original.isError ? (
            <RequestError
              message={original.error.message}
              retry={() => void original.refetch()}
            />
          ) : original.isPending ? (
            <Skeleton
              role="status"
              aria-label="Loading original text"
              className="h-24 w-full"
            />
          ) : (
            <SourceText text={original.data} label="Original source text" />
          )}
        </TabsContent>
        <TabsContent value="extracted">
          {extracting ? (
            <p className="text-sm text-muted-foreground" role="status">
              {document.status === "queued"
                ? "Waiting for extraction to start."
                : "Text extraction is in progress."}
            </p>
          ) : document.status === "failed" ? (
            <p className="text-sm text-muted-foreground">
              There is no extracted text. Open the original to inspect the file.
            </p>
          ) : pages.isError ? (
            <RequestError
              message={pages.error.message}
              retry={() => void pages.refetch()}
            />
          ) : pages.isPending ? (
            <Skeleton
              role="status"
              aria-label="Loading extracted text"
              className="h-24 w-full"
            />
          ) : extracted?.text.trim() ? (
            <div className="flex flex-col gap-2">
              {extracted.first_line !== null &&
                extracted.last_line !== null && (
                  <span className="text-xs text-muted-foreground">
                    {extracted.first_line === extracted.last_line
                      ? `Line ${extracted.first_line}`
                      : `Lines ${extracted.first_line}–${extracted.last_line}`}
                  </span>
                )}
              <SourceText text={extracted.text} label="Extracted source text" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {isPdf
                ? "No extracted text on this physical page."
                : "No extracted text is available."}
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
