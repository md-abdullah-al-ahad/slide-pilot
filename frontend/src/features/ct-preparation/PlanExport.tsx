import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { exportPlanText, planExportUrl } from "@/api/client";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";

const formats = {
  markdown: "Markdown",
  json: "JSON",
  ics: "Calendar (.ics)",
};
type Format = keyof typeof formats;

function ExportPreview({ planId, format }: { planId: string; format: Format }) {
  const preview = useQuery({
    queryKey: ["ct", "plans", "export", planId, format],
    queryFn: () => exportPlanText(planId, format),
    gcTime: 0,
  });
  return (
    <>
      {preview.isPending ? (
        <Skeleton role="status" aria-label="Loading export" className="h-24" />
      ) : preview.isError ? (
        <RequestError
          message={preview.error.message}
          retry={() => void preview.refetch()}
        />
      ) : (
        <pre
          tabIndex={0}
          aria-label="Export preview"
          className="max-h-[50svh] min-w-0 overflow-auto rounded-md border bg-muted/35 p-3 text-xs wrap-anywhere whitespace-pre-wrap"
        >
          {preview.data}
        </pre>
      )}
      <DialogFooter>
        {preview.isSuccess && (
          <Button size="sm" asChild>
            <a href={planExportUrl(planId, format)} download>
              <Download data-icon="inline-start" /> Download {formats[format]}
            </a>
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

export function PlanExport({ planId }: { planId: string }) {
  const [format, setFormat] = useState<Format | null>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline">
            <Download data-icon="inline-start" /> Export
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {(Object.keys(formats) as Format[]).map((value) => (
            <DropdownMenuItem key={value} onSelect={() => setFormat(value)}>
              {formats[value]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={format !== null}
        onOpenChange={(open) => {
          if (!open) setFormat(null);
        }}
      >
        <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {format ? formats[format] : "Study plan"} export
            </DialogTitle>
            <DialogDescription>
              Preview your study plan before downloading.
            </DialogDescription>
          </DialogHeader>
          {format && <ExportPreview planId={planId} format={format} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
