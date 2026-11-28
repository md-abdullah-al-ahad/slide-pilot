import { useState } from "react";
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  Search,
} from "lucide-react";
import { Link, useOutletContext } from "react-router";
import type { Course } from "@/api/courses";
import type { WorkspaceContext } from "@/components/layout/WorkspaceLayout";
import { coursePath } from "@/components/layout/navigation";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { NewCourseDialog } from "@/features/courses/NewCourseDialog";

const features = tableFeatures({
  columnFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { alphanumeric: sortFn_alphanumeric },
});

const helper = createColumnHelper<typeof features, Course>();
const columns = helper.columns([
  helper.accessor("name", {
    header: ({ column }) => {
      const sorted = column.getIsSorted();
      const Icon =
        sorted === "asc"
          ? ArrowUp
          : sorted === "desc"
            ? ArrowDown
            : ArrowUpDown;
      return (
        <Button
          variant="ghost"
          size="sm"
          onClick={column.getToggleSortingHandler()}
          className="-ml-2"
        >
          Name <Icon data-icon="inline-end" aria-hidden="true" />
        </Button>
      );
    },
    filterFn: "includesString",
    sortFn: "alphanumeric",
    cell: ({ row }) => (
      <Link
        to={coursePath(row.original.id)}
        className="flex items-center gap-2 py-1.5 font-medium hover:underline"
      >
        <BookOpen
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">{row.original.name}</span>
      </Link>
    ),
  }),
]);

function CoursesTable({
  courses,
  selectedCourseId,
}: {
  courses: Course[];
  selectedCourseId?: string;
}) {
  const [search, setSearch] = useState("");
  const table = useTable({
    features,
    columns,
    data: courses,
    getRowId: (course) => course.id,
    state: { columnFilters: search ? [{ id: "name", value: search }] : [] },
    initialState: { sorting: [{ id: "name", desc: false }] },
  });
  const rows = table.getRowModel().rows;

  return (
    <>
      <div className="relative max-w-64">
        <Search
          className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          aria-label="Search courses"
          type="search"
          placeholder="Search courses…"
          className="h-8 pl-8"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div className="overflow-hidden rounded-md border">
        <Table aria-label="Courses" className="table-fixed">
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => {
                  const sort = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={
                        sort === "asc"
                          ? "ascending"
                          : sort === "desc"
                            ? "descending"
                            : "none"
                      }
                      className="h-9 px-3"
                    >
                      <table.FlexRender header={header} />
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={
                  row.id === selectedCourseId ? "selected" : undefined
                }
              >
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id} className="px-3 py-1">
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell className="px-3 py-5 text-muted-foreground">
                  No courses match your search.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

export function CoursesPage() {
  const { courses, course, coursesPending, coursesError, refreshCourses } =
    useOutletContext<WorkspaceContext>();

  return (
    <section
      aria-labelledby="courses-heading"
      className="flex flex-col gap-4 px-4 py-5 sm:px-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1
          id="courses-heading"
          className="text-xl font-semibold tracking-tight"
        >
          My Courses
        </h1>
        <NewCourseDialog />
      </header>
      {coursesPending && (
        <div
          role="status"
          aria-label="Loading courses"
          className="flex flex-col gap-3"
        >
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}
      {coursesError && (
        <RequestError message={coursesError.message} retry={refreshCourses} />
      )}
      {!coursesPending && !coursesError && courses.length === 0 && (
        <WorkspaceState
          icon={BookOpen}
          title="No courses yet"
          description="Create a course to organize its syllabus, lecture materials, and past papers."
        />
      )}
      {courses.length > 0 && (
        <CoursesTable courses={courses} selectedCourseId={course?.id} />
      )}
    </section>
  );
}
