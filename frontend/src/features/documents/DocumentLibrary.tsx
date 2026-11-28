import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Ellipsis,
  FileSearch,
  Files,
  FileText,
  Search,
  X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import {
  ctDocumentUrl,
  originalDocumentUrl,
  type Course,
  type CourseDocument,
} from "@/api/courses";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import {
  canUseInCt,
  formats,
  isDocumentRole,
  isDocumentStatus,
  roleOptions,
  roles,
  statusOptions,
  statuses,
} from "./document-model";
import { DocumentInspector } from "./DocumentInspector";
import { DocumentStatus } from "./DocumentStatus";
import { documentsQuery } from "./queries";
import { UploadDocumentsDialog } from "./UploadDocumentsDialog";

const orders = {
  newest: "Recently added",
  name: "Name A to Z",
  nameDesc: "Name Z to A",
  pages: "Most PDF pages",
};

function DocumentFilter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map(([id, text]) => (
            <SelectItem key={id} value={id}>
              {text}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function DocumentActions({
  document,
  inspect,
}: {
  document: CourseDocument;
  inspect: () => void;
}) {
  const selection = { courseId: document.course_id, documentId: document.id };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Actions for ${document.filename}`}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={inspect}>
            <FileSearch /> Inspect document
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a
              href={originalDocumentUrl(selection)}
              target="_blank"
              rel="noreferrer"
            >
              <ArrowUpRight /> Open original
            </a>
          </DropdownMenuItem>
          {canUseInCt(document) && (
            <DropdownMenuItem asChild>
              <Link to={ctDocumentUrl(selection)}>Use in CT Preparation</Link>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DocumentLibrary({ course }: { course: Course }) {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("newest");
  const mobilePanel = useMediaQuery("(max-width: 1199px)");
  const focusedRow = useRef<HTMLButtonElement | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const libraryHeading = useRef<HTMLHeadingElement>(null);
  const {
    data: documents = [],
    isPending,
    error,
    refetch,
  } = useQuery(documentsQuery(course.id));

  const role = params.get("role");
  const status = params.get("status");
  const roleFilter = isDocumentRole(role) ? role : "all";
  const statusFilter = isDocumentStatus(status) ? status : "all";
  const id = params.get("document");
  const selected = documents.find((document) => document.id === id);
  const showDetails = Boolean(id);
  useEffect(() => {
    if (id && !mobilePanel) detailHeading.current?.focus();
  }, [id, mobilePanel]);
  const rows = documents.filter(
    (document) =>
      (roleFilter === "all" || document.role === roleFilter) &&
      (statusFilter === "all" || document.status === statusFilter) &&
      document.filename
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );
  if (order === "name" || order === "nameDesc") {
    rows.sort(
      (a, b) =>
        (order === "name" ? 1 : -1) * a.filename.localeCompare(b.filename),
    );
  }
  if (order === "pages") {
    const pages = (document: CourseDocument) =>
      document.format === "pdf" ? (document.page_count ?? -1) : -1;
    rows.sort((a, b) => pages(b) - pages(a));
  }

  function updateParam(key: string, value: string | null, replace = true) {
    const next = new URLSearchParams(params);
    if (value === null || value === "all") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace, preventScrollReset: true });
  }

  function inspect(document: CourseDocument, button?: HTMLButtonElement) {
    focusedRow.current = button ?? null;
    updateParam("document", document.id, false);
  }

  function focusLibrary() {
    if (focusedRow.current?.isConnected) focusedRow.current.focus();
    else libraryHeading.current?.focus();
  }

  function closeDetails() {
    updateParam("document", null);
  }

  const detail = selected ? (
    <DocumentInspector key={selected.id} document={selected} />
  ) : isPending ? (
    <Skeleton
      role="status"
      aria-label="Loading document"
      className="h-24 w-full"
    />
  ) : error ? (
    <RequestError message={error.message} retry={() => void refetch()} />
  ) : (
    <p className="text-sm text-muted-foreground">
      This document is unavailable in this course.
    </p>
  );

  return (
    <section className="flex min-w-0 flex-col gap-4 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={libraryHeading}
          tabIndex={-1}
          className="text-xl font-semibold tracking-tight"
        >
          Documents
        </h1>
        <UploadDocumentsDialog
          courseId={course.id}
          startingRole={isDocumentRole(role) ? role : undefined}
        />
      </header>
      <div
        className={cn(
          "grid min-w-0 gap-4",
          showDetails &&
            !mobilePanel &&
            "grid-cols-[minmax(0,1fr)_minmax(320px,38%)] items-start",
        )}
      >
        <div className="flex min-w-0 flex-col gap-3">
          {(documents.length > 0 ||
            roleFilter !== "all" ||
            statusFilter !== "all") && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-48">
                <Search
                  className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  placeholder="Search documents…"
                  className="h-8 pl-8"
                  aria-label="Search documents"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <DocumentFilter
                label="Filter by role"
                value={roleFilter}
                onChange={(value) => updateParam("role", value)}
                options={[
                  ["all", "All roles"],
                  ...roleOptions.map((item): [string, string] => [
                    item,
                    roles[item],
                  ]),
                ]}
              />
              <DocumentFilter
                label="Filter by processing status"
                value={statusFilter}
                onChange={(value) => updateParam("status", value)}
                options={[
                  ["all", "All statuses"],
                  ...statusOptions.map((item): [string, string] => [
                    item,
                    statuses[item],
                  ]),
                ]}
              />
              <DocumentFilter
                label="Sort documents"
                value={order}
                onChange={setOrder}
                options={Object.entries(orders)}
              />
            </div>
          )}
          {error && (
            <RequestError
              message={error.message}
              retry={() => void refetch()}
            />
          )}
          {isPending && (
            <Skeleton
              role="status"
              aria-label="Loading documents"
              className="h-24 w-full"
            />
          )}
          {!isPending && !error && documents.length === 0 && (
            <WorkspaceState
              icon={Files}
              title="No documents yet"
              description="Upload a syllabus, lecture deck, supporting material, or past paper."
            />
          )}
          {documents.length > 0 && (
            <div className="min-w-0 overflow-hidden rounded-md border">
              <Table aria-label="Course documents" className="table-fixed">
                <TableHeader>
                  <TableRow className="bg-muted/25">
                    <TableHead className="px-3">Name</TableHead>
                    <TableHead
                      className={cn(
                        "hidden w-44 sm:table-cell",
                        showDetails && !mobilePanel && "sm:hidden",
                      )}
                    >
                      Role
                    </TableHead>
                    <TableHead
                      className={cn(
                        "hidden w-24 md:table-cell",
                        showDetails && !mobilePanel && "md:hidden",
                      )}
                    >
                      Format
                    </TableHead>
                    <TableHead className="hidden w-16 text-right md:table-cell">
                      Pages
                    </TableHead>
                    <TableHead className="w-32">Status</TableHead>
                    <TableHead className="w-10 px-0">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((document) => (
                    <TableRow
                      key={document.id}
                      data-state={document.id === id ? "selected" : undefined}
                    >
                      <TableCell className="px-3 py-1.5">
                        <button
                          type="button"
                          aria-pressed={document.id === id}
                          title={document.filename}
                          aria-label={document.filename}
                          className="flex w-full min-w-0 items-center gap-2 rounded-sm text-left"
                          onClick={(event) =>
                            inspect(document, event.currentTarget)
                          }
                        >
                          <FileText
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate font-medium">
                              {document.filename}
                            </span>
                            <span
                              className={cn(
                                "truncate text-xs text-muted-foreground sm:hidden",
                                showDetails && !mobilePanel && "sm:block",
                              )}
                            >
                              {roles[document.role]}
                            </span>
                          </span>
                        </button>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "hidden truncate text-xs text-muted-foreground sm:table-cell",
                          showDetails && !mobilePanel && "sm:hidden",
                        )}
                      >
                        {roles[document.role]}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "hidden text-xs text-muted-foreground md:table-cell",
                          showDetails && !mobilePanel && "md:hidden",
                        )}
                      >
                        {formats[document.format]}
                      </TableCell>
                      <TableCell className="hidden text-right text-xs text-muted-foreground tabular-nums md:table-cell">
                        {document.format === "pdf"
                          ? (document.page_count ?? "—")
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <DocumentStatus status={document.status} />
                      </TableCell>
                      <TableCell className="px-0">
                        <DocumentActions
                          document={document}
                          inspect={() => inspect(document)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="px-3 py-5 text-muted-foreground"
                      >
                        No documents match your filters.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
        {showDetails && !mobilePanel && (
          <aside
            aria-label="Document details"
            className="flex min-w-0 flex-col gap-4 rounded-md border p-4"
          >
            <header className="flex min-w-0 items-start justify-between gap-2">
              <h2
                ref={detailHeading}
                tabIndex={-1}
                className="min-w-0 py-1 font-semibold wrap-anywhere"
              >
                {selected?.filename ?? "Document details"}
              </h2>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Close document details"
                onClick={() => {
                  closeDetails();
                  focusLibrary();
                }}
              >
                <X />
              </Button>
            </header>
            {detail}
          </aside>
        )}
      </div>

      {mobilePanel && (
        <Sheet
          open={showDetails}
          onOpenChange={(open) => {
            if (!open) closeDetails();
          }}
        >
          <SheetContent
            side="right"
            className="flex w-[min(100vw,30rem)] max-w-none gap-0 overflow-auto sm:max-w-none"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              focusLibrary();
            }}
          >
            <SheetHeader className="pr-12">
              <SheetTitle className="wrap-anywhere">
                {selected?.filename ?? "Document details"}
              </SheetTitle>
              <SheetDescription className="sr-only">
                Inspect the source file, extraction status, and text.
              </SheetDescription>
            </SheetHeader>
            <div className="min-w-0 p-4 pt-0">{detail}</div>
          </SheetContent>
        </Sheet>
      )}
    </section>
  );
}
