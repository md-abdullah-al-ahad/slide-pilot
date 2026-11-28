import { queryOptions } from "@tanstack/react-query";
import {
  getDocument,
  getOriginalText,
  getPages,
  listDocuments,
  type LibrarySelection,
} from "@/api/courses";
import { isExtracting } from "./document-model";

export function documentsQuery(courseId: string) {
  return queryOptions({
    queryKey: ["courses", courseId, "documents"],
    queryFn: ({ signal }) => listDocuments(courseId, signal),
    refetchInterval: ({ state }) =>
      state.data?.some((document) => isExtracting(document.status))
        ? 1500
        : false,
  });
}

export function documentQuery(selection: LibrarySelection) {
  return queryOptions({
    queryKey: [
      "courses",
      selection.courseId,
      "documents",
      selection.documentId,
    ],
    queryFn: ({ signal }) => getDocument(selection, signal),
    refetchInterval: ({ state }) =>
      state.data && isExtracting(state.data.status) ? 1500 : false,
  });
}

export function pagesQuery(selection: LibrarySelection) {
  return queryOptions({
    queryKey: [...documentQuery(selection).queryKey, "pages"],
    queryFn: ({ signal }) => getPages(selection, signal),
  });
}

export function originalTextQuery(selection: LibrarySelection) {
  return queryOptions({
    queryKey: [...documentQuery(selection).queryKey, "original-text"],
    queryFn: ({ signal }) => getOriginalText(selection, signal),
  });
}
