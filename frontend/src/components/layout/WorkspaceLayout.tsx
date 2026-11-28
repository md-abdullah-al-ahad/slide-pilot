/* Layout adapted from Circle by lndev-ui. See public/licenses/circle.txt. */
import { Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Check, ChevronsUpDown, Layers, Palette } from "lucide-react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useMatch,
  useSearchParams,
  type To,
} from "react-router";
import type { Course } from "@/api/courses";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { coursesQuery } from "@/features/courses/queries";
import { readPreference, writePreference } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { coursePath, courseSections, workspaceNav } from "./navigation";
import { ThemeToggle } from "./ThemeToggle";

const coursePreference = "slidepilot.course";

export interface WorkspaceContext {
  courses: Course[];
  course: Course | undefined;
  coursesPending: boolean;
  coursesError: Error | null;
  refreshCourses: () => void;
}

interface WorkspaceSidebarProps {
  course: Course | undefined;
  courses: Course[];
  pending: boolean;
  activeSection?: string;
  inCourse: boolean;
}

function WorkspaceSidebar({
  course,
  courses,
  pending,
  activeSection,
  inCourse,
}: WorkspaceSidebarProps) {
  const { setOpenMobile } = useSidebar();

  function closeMobile() {
    setOpenMobile(false);
  }

  return (
    <Sidebar>
      <SidebarHeader className="gap-3 px-3 pt-3">
        <div className="flex items-center justify-between">
          <Link
            to="/courses"
            onClick={closeMobile}
            className="flex items-center gap-2 rounded-sm px-1 text-[13px] leading-tight font-semibold"
          >
            <span className="grid size-6 place-items-center rounded bg-sidebar-primary text-sidebar-primary-foreground">
              <Layers className="size-3.5" aria-hidden="true" />
            </span>
            SlidePilot
          </Link>
          <div className="mr-7 lg:mr-0">
            <ThemeToggle />
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              className="h-8 border border-sidebar-border"
              aria-label="Select course"
            >
              <BookOpen className="text-muted-foreground" aria-hidden="true" />
              <span className="flex-1 truncate">
                {course?.name ??
                  (pending ? "Loading courses…" : "Select a course")}
              </span>
              <ChevronsUpDown
                className="text-muted-foreground"
                aria-hidden="true"
              />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-w-72 min-w-[var(--radix-dropdown-menu-trigger-width)]"
          >
            <DropdownMenuLabel>Courses</DropdownMenuLabel>
            <DropdownMenuGroup className="max-h-64 overflow-y-auto">
              {courses.map((item) => (
                <DropdownMenuItem key={item.id} asChild>
                  <Link to={coursePath(item.id)} onClick={closeMobile}>
                    <span className="flex-1 truncate">{item.name}</span>
                    {item.id === course?.id && <Check aria-label="Selected" />}
                  </Link>
                </DropdownMenuItem>
              ))}
              {courses.length === 0 && (
                <DropdownMenuItem disabled>
                  {pending ? "Loading…" : "No courses available"}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link to="/courses" onClick={closeMobile}>
                  My Courses
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Workspace navigation" className="flex flex-col gap-2">
          <SidebarGroup>
            <SidebarGroupLabel>Workspace</SidebarGroupLabel>
            <SidebarMenu>
              {workspaceNav.map(({ path, label, icon: Icon }) => (
                <SidebarMenuItem key={path}>
                  <SidebarMenuButton asChild className="text-[13px]">
                    <NavLink
                      to={path}
                      end={path !== "/ct"}
                      onClick={closeMobile}
                    >
                      <Icon
                        className="text-muted-foreground"
                        aria-hidden="true"
                      />
                      {label}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>Selected course</SidebarGroupLabel>
            <SidebarMenu>
              {courseSections.map(({ id, label, icon: Icon }) => (
                <SidebarMenuItem key={id}>
                  {course ? (
                    <SidebarMenuButton
                      asChild
                      isActive={inCourse && activeSection === id}
                      className="text-[13px]"
                    >
                      <NavLink
                        to={coursePath(course.id, id)}
                        end
                        onClick={closeMobile}
                      >
                        <Icon
                          className="text-muted-foreground"
                          aria-hidden="true"
                        />
                        {label}
                      </NavLink>
                    </SidebarMenuButton>
                  ) : (
                    <SidebarMenuButton
                      type="button"
                      disabled
                      className="text-[13px]"
                    >
                      <Icon
                        className="text-muted-foreground"
                        aria-hidden="true"
                      />
                      {label}
                    </SidebarMenuButton>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      {import.meta.env.DEV && (
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild className="text-[13px]">
                <NavLink to="/dev/design-system" onClick={closeMobile}>
                  <Palette
                    className="text-muted-foreground"
                    aria-hidden="true"
                  />{" "}
                  Design system
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      )}
    </Sidebar>
  );
}

interface Crumb {
  label: string;
  to?: To;
}

function WorkspaceBreadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap gap-1.5 text-[13px] sm:gap-2">
        {items.map(({ label, to }, index) => (
          <BreadcrumbSegment
            key={index}
            label={label}
            to={to}
            first={index === 0}
          />
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function BreadcrumbSegment({ label, to, first }: Crumb & { first: boolean }) {
  return (
    <>
      {!first && <BreadcrumbSeparator />}
      <BreadcrumbItem className={cn("min-w-0", to && "max-w-32 sm:max-w-56")}>
        {to ? (
          <BreadcrumbLink asChild>
            <Link to={to} className="truncate">
              {label}
            </Link>
          </BreadcrumbLink>
        ) : (
          <BreadcrumbPage className="truncate font-medium">
            {label}
          </BreadcrumbPage>
        )}
      </BreadcrumbItem>
    </>
  );
}

export function WorkspaceLayout() {
  const location = useLocation();
  const ctMatch = useMatch("/ct/*");
  const courseMatch = useMatch("/courses/:courseId/:section?");
  const [params] = useSearchParams();
  const [remembered, setRemembered] = useState(() =>
    readPreference(coursePreference),
  );
  const {
    data: courses = [],
    isPending,
    error,
    refetch,
  } = useQuery(coursesQuery);

  const requestedCourse =
    courseMatch?.params.courseId ??
    (ctMatch || location.pathname === "/final" ? params.get("course") : null);
  const course = courses.find(
    (item) => item.id === (requestedCourse ?? remembered),
  );
  const section = courseMatch?.params.section ?? "overview";
  const sectionLabel = courseSections.find(
    (item) => item.id === section,
  )?.label;

  useEffect(() => {
    if (course && requestedCourse) writePreference(coursePreference, course.id);
  }, [course, requestedCourse]);

  // Use the route as the source of truth when a course is selected.
  if (course && requestedCourse && course.id !== remembered) {
    setRemembered(course.id);
  }

  const pageLabel =
    workspaceNav.find((item) => item.path === location.pathname)?.label ??
    (location.pathname === "/dev/design-system"
      ? "Design system"
      : "Page not found");
  const crumbs: Crumb[] = courseMatch
    ? [
        { label: "My Courses", to: "/courses" },
        ...(section === "overview"
          ? [{ label: course?.name ?? "Course" }]
          : [
              {
                label: course?.name ?? "Course",
                to: coursePath(courseMatch.params.courseId!),
              },
              { label: sectionLabel ?? "Page not found" },
            ]),
      ]
    : ctMatch?.params["*"]
      ? [
          {
            label: "CT Preparation",
            to: { pathname: "/ct", search: location.search },
          },
          {
            label:
              ctMatch.params["*"] === "plans" ? "Saved plans" : "Study plan",
          },
        ]
      : [{ label: pageLabel }];

  return (
    <SidebarProvider>
      <a
        href="#workspace-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:bg-popover focus:px-3 focus:py-2"
      >
        Skip to workspace
      </a>
      <WorkspaceSidebar
        course={course}
        courses={courses}
        pending={isPending}
        activeSection={section}
        inCourse={Boolean(courseMatch)}
      />
      <div className="h-svh min-w-0 flex-1 overflow-hidden lg:p-2">
        <div className="flex h-full w-full flex-col overflow-hidden bg-container lg:rounded-md lg:border">
          <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3 lg:h-12">
            <SidebarTrigger />
            <WorkspaceBreadcrumbs items={crumbs} />
          </header>
          <main
            id="workspace-content"
            tabIndex={-1}
            className="min-h-0 w-full flex-1 overflow-auto"
          >
            <Suspense
              fallback={
                <div className="p-6">
                  <Skeleton
                    role="status"
                    aria-label="Loading workspace"
                    className="h-12 w-full"
                  />
                </div>
              }
            >
              <Outlet
                context={
                  {
                    courses,
                    course,
                    coursesPending: isPending,
                    coursesError: error,
                    refreshCourses: () => {
                      void refetch();
                    },
                  } satisfies WorkspaceContext
                }
              />
            </Suspense>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
