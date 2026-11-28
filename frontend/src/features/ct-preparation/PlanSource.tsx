import { useQuery } from "@tanstack/react-query";
import type { LibrarySelection } from "@/api/courses";
import { RequestError } from "@/components/shared/WorkspaceState";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentInspector } from "@/features/documents/DocumentInspector";
import { documentQuery, pagesQuery } from "@/features/documents/queries";

function SourcePreview({
  selection,
  slide,
}: {
  selection: LibrarySelection;
  slide?: number;
}) {
  const document = useQuery(documentQuery(selection));
  const mapPage = slide !== undefined && document.data?.format === "pdf";
  const pages = useQuery({ ...pagesQuery(selection), enabled: mapPage });

  if (document.isPending || (mapPage && pages.isPending)) {
    return (
      <Skeleton
        role="status"
        aria-label="Loading lecture source"
        className="h-36 w-full"
      />
    );
  }
  if (document.isError)
    return (
      <RequestError
        message={document.error.message}
        retry={() => void document.refetch()}
      />
    );
  if (mapPage && pages.isError)
    return (
      <RequestError
        message={pages.error.message}
        retry={() => void pages.refetch()}
      />
    );

  // The CT PDF adapter numbers only pages with extracted text.
  const physicalPage = mapPage
    ? pages.data?.filter((page) => page.text)[slide - 1]?.number
    : undefined;
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="font-medium wrap-anywhere">{document.data.filename}</p>
        {slide !== undefined && (
          <p className="text-xs text-muted-foreground">
            {physicalPage !== undefined
              ? `Slide ${slide} · Physical page ${physicalPage}`
              : mapPage
                ? `Physical page unavailable for slide ${slide}.`
                : "Text sources are shown as a whole document."}
          </p>
        )}
      </div>
      <DocumentInspector
        document={document.data}
        startPage={physicalPage}
        showCtAction={false}
      />
    </div>
  );
}

export function PlanSource({
  selection,
  slide,
  onClose,
}: {
  selection: LibrarySelection;
  slide?: number;
  onClose: () => void;
}) {
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full gap-0 sm:max-w-xl">
        <SheetHeader className="border-b pr-10">
          <SheetTitle>Lecture source</SheetTitle>
          <SheetDescription>
            Original material and extracted text from the course library.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <SourcePreview selection={selection} slide={slide} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
