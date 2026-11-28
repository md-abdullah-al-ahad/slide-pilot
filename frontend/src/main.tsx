import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { CourseLibraryPage } from "./CourseLibraryPage";
import "./styles.css";
import "./courses.css";

const isFinal = window.location.pathname.replace(/\/+$/, "") === "/final";
const params = new URLSearchParams(window.location.search);
const courseId = params.get("course");
const documentId = params.get("document");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <nav className="mode-nav" aria-label="Preparation mode">
      <a href="/ct" aria-current={!isFinal ? "page" : undefined}>CT Preparation</a>
      <a href={courseId ? "/final?course=" + encodeURIComponent(courseId) : "/final"}
        aria-current={isFinal ? "page" : undefined}>Final Exam Preparation</a>
    </nav>
    {isFinal ? (
      <CourseLibraryPage initialCourseId={courseId} />
    ) : (
      <App initialLibrarySelection={courseId && documentId ? { courseId, documentId } : undefined} />
    )}
  </StrictMode>,
);
