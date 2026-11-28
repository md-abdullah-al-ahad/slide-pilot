import { useState } from "react";
import type { ReactNode } from "react";
import { ArrowUpRight, ChevronsUpDown, GraduationCap, Layers, Menu, X } from "lucide-react";
import { SlidePilotLogo } from "./StitchIcons";

interface AppShellProps {
  mode: "ct" | "final";
  courseId?: string | null;
  courseTitle?: string;
  courseCode?: string | null;
  onCourseSwitcherClick?: () => void;
  pageSubtitle?: string;
  sidebarContent: ReactNode;
  headerActions?: ReactNode;
  hideSidebar?: boolean;
  children: ReactNode;
}

export function AppShell({
  mode,
  courseId,
  courseTitle,
  courseCode,
  onCourseSwitcherClick,
  pageSubtitle,
  sidebarContent,
  headerActions,
  hideSidebar = false,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const finalHref = courseId ? "/final?course=" + encodeURIComponent(courseId) : "/final";
  const modeLabel = mode === "ct" ? "CT Preparation" : "Final Exam Preparation";

  return (
    <div className="app-shell" data-focus={hideSidebar}>
      <a className="skip-link" href="#workspace">Skip to content</a>
      <header className="app-topbar">
        <div className="app-topbar-path">
          {!hideSidebar && (
            <button
              type="button"
              className="app-menu-toggle"
              aria-label={mobileOpen ? "Close workspace menu" : "Open workspace menu"}
              aria-expanded={mobileOpen}
              aria-controls="workspace-navigation"
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          )}
          <span className="app-topbar-mode">{modeLabel}</span>
          {pageSubtitle && <span className="app-topbar-section">{pageSubtitle}</span>}
        </div>
        {headerActions && <div className="app-topbar-actions">{headerActions}</div>}
      </header>

      {!hideSidebar && (
        <aside className="app-sidebar" id="workspace-navigation" data-open={mobileOpen}>
          <a href="/" className="app-brand">
            <span className="app-brand-mark"><SlidePilotLogo /></span>
            SlidePilot
          </a>
          <nav aria-label="Workspace navigation" className="app-nav">
            <div className="app-nav-modes">
              <a className="app-mode-link" href="/ct" aria-current={mode === "ct" ? "page" : undefined}>
                <Layers size={18} aria-hidden="true" />
                CT Preparation
              </a>
              <a className="app-mode-link" href={finalHref} aria-current={mode === "final" ? "page" : undefined}>
                <GraduationCap size={18} aria-hidden="true" />
                Final Exam Preparation
              </a>
            </div>
            {courseTitle && onCourseSwitcherClick && (
              <button
                className="app-course-switch"
                type="button"
                onClick={() => {
                  onCourseSwitcherClick();
                  setMobileOpen(false);
                }}
              >
                <span>
                  <strong>{courseTitle}</strong>
                  {courseCode && <small>{courseCode}</small>}
                </span>
                <ChevronsUpDown size={16} aria-hidden="true" />
              </button>
            )}
            {sidebarContent && (
              <div
                className="app-subnav"
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("button, a")) setMobileOpen(false);
                }}
              >
                {sidebarContent}
              </div>
            )}
          </nav>
          <a href="/docs" target="_blank" rel="noreferrer" className="app-docs-link">
            OpenAPI Docs <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </aside>
      )}

      <main className="app-main" id="workspace" tabIndex={-1}>
        <div className="app-content">{children}</div>
      </main>
    </div>
  );
}
