import { coursePath, type CourseSection } from "@/components/layout/navigation";

export function examPath(
  course: string,
  section: CourseSection["id"] | "final",
  params: Record<string, string | undefined> = {},
) {
  const search = new URLSearchParams();
  if (section === "final") search.set("course", course);
  for (const [key, value] of Object.entries(params))
    if (value) search.set(key, value);
  const path = section === "final" ? "/final" : coursePath(course, section);
  return search.size ? path + "?" + search.toString() : path;
}

export function humanize(value: string) {
  const words = value.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function minutesLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h${rest ? ` ${rest}m` : ""}` : `${rest} min`;
}

export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    new Date(date.length === 10 ? date + "T12:00:00" : date),
  );
