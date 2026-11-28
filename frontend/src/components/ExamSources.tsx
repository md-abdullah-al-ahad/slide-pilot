import { originalDocumentUrl } from "../api/courses";
import type { CourseDocument } from "../api/courses";
import type { Source } from "../api/exams";

export interface SourceContext {
  courseId: string;
  documents: Map<string, CourseDocument>;
}

export function ExamSources({ refs, context }: { refs: Source[]; context: SourceContext }) {
  if (!refs.length) return null;
  return (
    <ul className="exam-sources">
      {refs.map((ref, index) => {
        const document = context.documents.get(ref.document_id);
        const location = document?.format === "pdf" || !ref.first_line
          ? "page " + ref.page
          : "line " + ref.first_line + (ref.last_line !== ref.first_line ? "–" + ref.last_line : "");
        const url = originalDocumentUrl({ courseId: context.courseId, documentId: ref.document_id });
        return (
          <li key={[ref.document_id, ref.page, ref.first_line, index].join(":")}>
            <a href={url + (document?.format === "pdf" ? "#page=" + ref.page : "")}
              target="_blank" rel="noreferrer" title={ref.quote || undefined}>
              {document?.filename ?? "Original document"} · {location}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
