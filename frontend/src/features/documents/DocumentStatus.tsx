import type { DocumentStatus as Status } from "@/api/courses";
import {
  CircleAlert,
  CircleCheck,
  Clock3,
  FileSearch,
  LoaderCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { statuses } from "./document-model";

const icons = {
  queued: Clock3,
  processing: LoaderCircle,
  ready: CircleCheck,
  needs_ocr: FileSearch,
  failed: CircleAlert,
};

const colors = {
  queued: "text-muted-foreground",
  processing: "text-muted-foreground",
  ready: "text-status-positive",
  needs_ocr: "text-status-warning",
  failed: "text-destructive-foreground",
};

export function DocumentStatus({ status }: { status: Status }) {
  const Icon = icons[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          colors[status],
          status === "processing" && "animate-spin",
        )}
        aria-hidden="true"
      />
      {statuses[status]}
    </span>
  );
}
