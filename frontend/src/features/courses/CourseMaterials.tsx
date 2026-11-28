import {
  ArrowRight,
  BookOpen,
  FileText,
  Files,
  GraduationCap,
  ScrollText,
} from "lucide-react";
import { Link } from "react-router";
import type { Course, CourseDocument } from "@/api/courses";
import { coursePath } from "@/components/layout/navigation";
import { roles, roleOptions } from "@/features/documents/document-model";

const icons = {
  syllabus: ScrollText,
  lecture: BookOpen,
  supporting_material: Files,
  past_paper: FileText,
};
const materialNames = {
  ...roles,
  lecture: "Lecture materials",
  past_paper: "Past examination papers",
};

export function CourseMaterials({
  course,
  documents,
}: {
  course: Course;
  documents: CourseDocument[];
}) {
  return (
    <ul className="divide-y rounded-md border" aria-label="Study materials">
      {roleOptions.map((role) => {
        const Icon = icons[role];
        const matching = documents.filter((document) => document.role === role);
        const ready = matching.filter(
          (document) => document.status === "ready",
        ).length;
        return (
          <li key={role}>
            <Link
              to={coursePath(course.id, "documents") + "?role=" + role}
              className="flex min-h-10 items-center gap-2.5 px-3 py-2 hover:bg-muted"
            >
              <Icon
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="flex-1 font-medium">{materialNames[role]}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {matching.length > 0
                  ? `${ready} of ${matching.length} ready`
                  : "None uploaded"}
              </span>
              <ArrowRight
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function PreparationLinks({
  course,
  hasCtMaterial,
  hasReadySyllabus,
}: {
  course: Course;
  hasCtMaterial?: boolean;
  hasReadySyllabus?: boolean;
}) {
  const modes = [
    {
      id: "ct",
      icon: BookOpen,
      title: "CT Preparation",
      note:
        hasCtMaterial === undefined
          ? undefined
          : hasCtMaterial
            ? "Lecture materials ready"
            : "Needs a ready lecture or supporting file",
    },
    {
      id: "final",
      icon: GraduationCap,
      title: "Final Exam Preparation",
      note:
        hasReadySyllabus === undefined
          ? undefined
          : hasReadySyllabus
            ? "Syllabus ready"
            : "Needs a syllabus with extractable text",
    },
  ];
  return (
    <ul className="divide-y rounded-md border" aria-label="Preparation modes">
      {modes.map(({ id, icon: Icon, title, note }) => (
        <li key={id}>
          <Link
            to={`/${id}?course=${encodeURIComponent(course.id)}`}
            className="flex min-h-10 items-center gap-2.5 px-3 py-2 hover:bg-muted"
          >
            <Icon
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium">{title}</span>
              {note && (
                <span className="text-xs text-muted-foreground">{note}</span>
              )}
            </span>
            <ArrowRight
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
