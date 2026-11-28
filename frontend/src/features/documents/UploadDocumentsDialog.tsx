import { useId, useRef, useState, type FormEvent } from "react";
import type { VariantProps } from "class-variance-authority";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { uploadDocument, type DocumentRole } from "@/api/courses";
import { Button, type buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  isDocumentRole,
  roleOptions,
  roles,
  validateUpload,
} from "./document-model";
import { DocumentStatus } from "./DocumentStatus";
import { documentsQuery } from "./queries";

type Entry = {
  id: number;
  file: File;
  role: DocumentRole;
  invalid?: string;
  state: "pending" | "uploading" | "uploaded" | "error";
  message?: string;
  documentId?: string;
};

export function UploadDocumentsDialog({
  courseId,
  startingRole = "lecture",
  variant = "default",
}: {
  courseId: string;
  startingRole?: DocumentRole;
  variant?: VariantProps<typeof buttonVariants>["variant"];
}) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const fieldId = useId();
  const queryClient = useQueryClient();
  const query = documentsQuery(courseId);
  const { data: documents } = useQuery({
    ...query,
    enabled: false,
    refetchInterval: false,
  });
  const uploadable = entries.filter(
    ({ invalid, state }) =>
      !invalid && (state === "pending" || state === "error"),
  );

  function addFiles(files: FileList) {
    const added = Array.from(files, (file): Entry => ({
      id: nextId.current++,
      file,
      role: startingRole,
      invalid: validateUpload(file),
      state: "pending",
    }));
    setEntries((previous) => [...previous, ...added]);
  }

  function updateEntry(id: number, patch: Partial<Entry>) {
    setEntries((previous) =>
      previous.map((entry) =>
        entry.id === id ? { ...entry, ...patch } : entry,
      ),
    );
  }

  function changeOpen(next: boolean) {
    if (busy) return;
    setOpen(next);
    if (!next) {
      setEntries([]);
      setDragging(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !uploadable.length) return;
    setBusy(true);
    let accepted = 0;

    try {
      for (const entry of uploadable) {
        updateEntry(entry.id, { state: "uploading", message: undefined });
        try {
          const document = await uploadDocument(
            courseId,
            entry.file,
            entry.role,
          );
          await queryClient.cancelQueries({
            queryKey: query.queryKey,
            exact: true,
          });
          queryClient.setQueryData(query.queryKey, (previous) =>
            previous?.some((item) => item.id === document.id)
              ? previous
              : [document, ...(previous ?? [])],
          );
          updateEntry(entry.id, { state: "uploaded", documentId: document.id });
          accepted++;
        } catch (error) {
          updateEntry(entry.id, {
            state: "error",
            message:
              error instanceof Error
                ? error.message
                : "The upload failed. Try again.",
          });
        }
      }
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({
        queryKey: query.queryKey,
        exact: true,
      });
    }

    if (accepted)
      toast.success(
        accepted === 1 ? "1 file uploaded" : `${accepted} files uploaded`,
      );
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={variant}>
          <Upload data-icon="inline-start" /> Upload documents
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-auto sm:max-w-2xl"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>Upload documents</DialogTitle>
          <DialogDescription>
            PDF, Markdown, or TXT. Up to 15 MB per file.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(event) => void submit(event)}
        >
          <FieldGroup className="gap-3">
            <Field
              orientation="horizontal"
              className={cn(
                "flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3",
                dragging && "border-ring bg-accent",
              )}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes("Files")) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = busy ? "none" : "copy";
                  if (!busy) setDragging(true);
                }
              }}
              onDragLeave={(event) => {
                if (
                  !(event.relatedTarget instanceof Node) ||
                  !event.currentTarget.contains(event.relatedTarget)
                )
                  setDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (!busy) addFiles(event.dataTransfer.files);
              }}
            >
              <FieldLabel htmlFor={fieldId} className="w-auto">
                Drop files here
              </FieldLabel>
              <Input
                id={fieldId}
                ref={input}
                type="file"
                accept=".pdf,.md,.markdown,.txt"
                multiple
                className="sr-only"
                tabIndex={-1}
                disabled={busy}
                onChange={(event) => {
                  if (event.currentTarget.files)
                    addFiles(event.currentTarget.files);
                  event.currentTarget.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-auto"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                Choose files
              </Button>
            </Field>
            {entries.length > 0 && (
              <ul
                aria-label="Files to upload"
                className="max-h-[45svh] divide-y overflow-auto rounded-md border"
              >
                {entries.map((entry) => {
                  const filename = entry.file.name;
                  const error = entry.invalid ?? entry.message;
                  const document = documents?.find(
                    (item) => item.id === entry.documentId,
                  );
                  return (
                    <li
                      key={entry.id}
                      className="grid min-w-0 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                    >
                      <div className="min-w-0">
                        <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
                          <FileText
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 wrap-anywhere">
                            {filename}
                          </span>
                        </p>
                        <div
                          className="mt-1 text-xs text-muted-foreground"
                          role="status"
                        >
                          {entry.state === "uploading" && (
                            <span className="inline-flex items-center gap-1.5">
                              <Spinner /> Uploading
                            </span>
                          )}
                          {entry.state === "uploaded" && (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              Uploaded
                              {document && (
                                <>
                                  {" "}
                                  · <DocumentStatus status={document.status} />
                                </>
                              )}
                            </span>
                          )}
                        </div>
                        {error && <FieldError>{error}</FieldError>}
                      </div>
                      <div className="flex items-center gap-2">
                        <Select
                          value={entry.role}
                          disabled={
                            busy ||
                            Boolean(entry.invalid) ||
                            entry.state === "uploaded"
                          }
                          onValueChange={(value) => {
                            if (isDocumentRole(value))
                              updateEntry(entry.id, { role: value });
                          }}
                        >
                          <SelectTrigger
                            size="sm"
                            className="w-44"
                            aria-label={`Role for ${filename}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {roleOptions.map((role) => (
                                <SelectItem key={role} value={role}>
                                  {roles[role]}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        {entry.state !== "uploaded" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={busy}
                            aria-label={`Remove ${filename} from upload`}
                            onClick={() =>
                              setEntries((previous) =>
                                previous.filter((item) => item.id !== entry.id),
                              )
                            }
                          >
                            <X />
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => changeOpen(false)}
              disabled={busy}
            >
              {entries.some((entry) => entry.state === "uploaded")
                ? "Done"
                : "Cancel"}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={busy || !uploadable.length}
            >
              {busy && <Spinner data-icon="inline-start" />}{" "}
              {busy
                ? "Uploading…"
                : `Upload files${uploadable.length ? ` (${uploadable.length})` : ""}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
