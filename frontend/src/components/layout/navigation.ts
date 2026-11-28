import {
  BookOpen,
  ChartNoAxesCombined,
  ClipboardList,
  Files,
  LayoutList,
  Route,
  ScrollText,
} from "lucide-react";

export const courseSections = [
  { id: "overview", label: "Overview", icon: LayoutList },
  { id: "documents", label: "Documents", icon: Files },
  { id: "intelligence", label: "Exam Intelligence", icon: ChartNoAxesCombined },
  { id: "questions", label: "Question Bank", icon: BookOpen },
  { id: "roadmap", label: "Study Roadmap", icon: Route },
  { id: "practice", label: "Exam Practice", icon: ScrollText },
] as const;

export const workspaceNav = [
  { path: "/courses", label: "My Courses", icon: LayoutList },
  { path: "/ct", label: "CT Preparation", icon: ClipboardList },
  { path: "/final", label: "Final Exam Preparation", icon: BookOpen },
] as const;

export type CourseSection = (typeof courseSections)[number];
export function coursePath(
  id: string,
  section: CourseSection["id"] = "overview",
) {
  return (
    "/courses/" +
    encodeURIComponent(id) +
    (section === "overview" ? "" : "/" + section)
  );
}
