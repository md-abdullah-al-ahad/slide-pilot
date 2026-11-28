import { queryOptions } from "@tanstack/react-query";
import { listCourses, listDocuments } from "@/api/courses";

export const coursesQuery = queryOptions({
  queryKey: ["courses"],
  queryFn: listCourses,
});

export function documentsQuery(courseId: string) {
  return queryOptions({
    queryKey: ["courses", courseId, "documents"],
    queryFn: () => listDocuments(courseId),
  });
}
