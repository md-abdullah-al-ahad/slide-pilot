import { queryOptions } from "@tanstack/react-query";
import { listCourses } from "@/api/courses";

export const coursesQuery = queryOptions({
  queryKey: ["courses"],
  queryFn: listCourses,
});
