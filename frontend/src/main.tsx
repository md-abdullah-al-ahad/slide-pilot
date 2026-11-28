import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "./styles/stitch.css";
import App from "./App";
import { CourseLibraryPage } from "./CourseLibraryPage";

const isFinal = window.location.pathname.replace(/\/+$/, "") === "/final";
const params = new URLSearchParams(window.location.search);
const courseId = params.get("course");
const documentId = params.get("document");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isFinal ? (
      <CourseLibraryPage initialCourseId={courseId} />
    ) : (
      <App initialLibrarySelection={courseId && documentId ? { courseId, documentId } : undefined} />
    )}
  </StrictMode>,
);
