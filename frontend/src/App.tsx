import { useEffect, useState } from "react";
import {
  generatePlan,
  getPlan,
  listPlans,
  rebudgetPlan,
  updatePhaseProgress,
} from "./api/client";
import { generateCoursePlan, getDocument } from "./api/courses";
import type { CourseDocument, LibrarySelection } from "./api/courses";
import type { StudyPlanResponse, StudyPlanSummary } from "./api/types";
import { FileText, Plus } from "lucide-react";
import { AppShell } from "./components/AppShell";
import { DeckUpload } from "./components/DeckUpload";
import { ExportPanel } from "./components/ExportPanel";
import { PhaseTimeline } from "./components/PhaseTimeline";
import { SlideDepthMatrix } from "./components/SlideDepthMatrix";
import "./styles.css";

type TabName = "phases" | "slides" | "export";

interface AppProps {
  initialLibrarySelection?: LibrarySelection;
}

export default function App({ initialLibrarySelection }: AppProps) {
  const [savedPlans, setSavedPlans] = useState<StudyPlanSummary[]>([]);
  const [activePlan, setActivePlan] = useState<StudyPlanResponse | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [librarySelection, setLibrarySelection] = useState(initialLibrarySelection);
  const [libraryDocument, setLibraryDocument] = useState<CourseDocument | null>(null);
  const [syllabusText, setSyllabusText] = useState("");
  const [availableMinutes, setAvailableMinutes] = useState(60);
  const [studyMode, setStudyMode] = useState("ct_prep");
  const [retrievalStrategy, setRetrievalStrategy] = useState("bm25");
  const [activeTab, setActiveTab] = useState<TabName>("phases");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshSavedList = async () => {
    try {
      const items = await listPlans();
      setSavedPlans(items);
    } catch {
      // Keep UI responsive even if initial list fails
    }
  };

  useEffect(() => {
    void refreshSavedList();
  }, []);

  useEffect(() => {
    if (!librarySelection) return;
    let active = true;
    getDocument(librarySelection)
      .then((document) => {
        if (!active) return;
        if (
          document.status === "ready" &&
          (document.role === "lecture" || document.role === "supporting_material")
        ) {
          setLibraryDocument(document);
        } else {
          setError("Choose a ready lecture or supporting material from the course library.");
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [librarySelection]);

  const handleSelectFile = (file: File | null) => {
    setLibrarySelection(undefined);
    setLibraryDocument(null);
    if (librarySelection) {
      window.history.replaceState(null, "", window.location.pathname);
      setError(null);
    }
    setSelectedFile(file);
  };

  const handlePlanLoaded = (plan: StudyPlanResponse) => {
    setActivePlan(plan);
    setAvailableMinutes(plan.available_minutes);
    setStudyMode(plan.study_mode);
    setRetrievalStrategy(plan.retrieval_strategy);
    setActiveTab("phases");
    void refreshSavedList();
  };

  const handleGenerate = async () => {
    if (!selectedFile && !(librarySelection && libraryDocument)) return;
    setLoading(true);
    setError(null);
    try {
      const plan =
        librarySelection && libraryDocument
          ? await generateCoursePlan(librarySelection, {
              syllabus_text: syllabusText,
              available_minutes: availableMinutes,
              study_mode: studyMode,
              retrieval_strategy: retrievalStrategy,
            })
          : await generatePlan({
              file: selectedFile,
              syllabusText,
              availableMinutes,
              studyMode,
              retrievalStrategy,
            });
      handlePlanLoaded(plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate plan.");
    } finally {
      setLoading(false);
    }
  };

  const handleLoadDemo = async () => {
    setLoading(true);
    setError(null);
    try {
      const plan = await generatePlan({
        sampleId: "adversarial_search_demo",
        syllabusText,
        availableMinutes,
        studyMode,
        retrievalStrategy,
      });
      handlePlanLoaded(plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load demo plan.");
    } finally {
      setLoading(false);
    }
  };

  const handleRebudget = async () => {
    if (!activePlan) return;
    setLoading(true);
    setError(null);
    try {
      const updated = await rebudgetPlan(
        activePlan.id,
        availableMinutes,
        studyMode,
        retrievalStrategy,
      );
      handlePlanLoaded(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to re-budget plan.");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectSaved = async (planId: string) => {
    if (!planId) return;
    setLoading(true);
    setError(null);
    try {
      const plan = await getPlan(planId);
      handlePlanLoaded(plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load saved plan.");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleComplete = async (phaseId: string, completed: boolean) => {
    if (!activePlan) return;
    try {
      const updated = await updatePhaseProgress(activePlan.id, phaseId, { completed });
      setActivePlan(updated);
      void refreshSavedList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update phase.");
    }
  };

  const handleConfidenceChange = async (phaseId: string, rating: number) => {
    if (!activePlan) return;
    try {
      const updated = await updatePhaseProgress(activePlan.id, phaseId, {
        confidence_rating: rating,
      });
      setActivePlan(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update confidence.");
    }
  };

  const skippedCount = activePlan
    ? activePlan.slide_analyses.filter((s) => s.depth_tier === "skip").length
    : 0;
  const deferredCount = activePlan
    ? activePlan.slide_analyses.filter((s) => s.deferred).length
    : 0;

  const sidebarContent = (
    <>
      <button
        type="button"
        aria-current={!activePlan ? "page" : undefined}
        onClick={() => setActivePlan(null)}
        className="app-subnav-link"
      >
        <Plus size={17} aria-hidden="true" />
        <span>New study plan</span>
      </button>
      {savedPlans.length > 0 && (
        <>
          <p className="app-nav-label">Saved plans</p>
          {savedPlans.map((plan) => (
            <button
              key={plan.id}
              type="button"
              aria-current={activePlan?.id === plan.id ? "page" : undefined}
              onClick={() => void handleSelectSaved(plan.id)}
              className="app-subnav-link"
            >
              <FileText size={17} aria-hidden="true" />
              <span>{plan.title}</span>
              <small>{plan.total_allocated_minutes}m</small>
            </button>
          ))}
        </>
      )}
    </>
  );

  const headerActions = savedPlans.length > 0 ? (
    <select
      aria-label="Saved study plans"
      value={activePlan?.id ?? ""}
      onChange={(e) => void handleSelectSaved(e.target.value)}
      className="h-8 text-xs bg-surface-container-lowest border border-outline-variant rounded-lg px-2.5 text-on-surface"
    >
      <option value="">Saved Plans ({savedPlans.length})</option>
      {savedPlans.map((p) => (
        <option key={p.id} value={p.id}>
          {p.title} ({p.total_allocated_minutes}m)
        </option>
      ))}
    </select>
  ) : undefined;

  return (
    <AppShell
      mode="ct"
      courseId={librarySelection?.courseId}
      pageSubtitle={activePlan ? "Study plan" : "New study plan"}
      sidebarContent={sidebarContent}
      headerActions={headerActions}
    >
      <div className="ct-workspace">
        <header className="page-intro">
          <h1>{activePlan?.title ?? "Turn slides into a study plan"}</h1>
          {!activePlan && <p>Add a lecture deck and set your study time. SlidePilot will show you what to focus on, skim, or skip.</p>}
        </header>
        <DeckUpload
          selectedFile={selectedFile}
          selectedDocumentName={libraryDocument?.filename}
          onClearDocument={() => handleSelectFile(null)}
          syllabusText={syllabusText}
          availableMinutes={availableMinutes}
          studyMode={studyMode}
          retrievalStrategy={retrievalStrategy}
          loading={loading}
          onFileChange={handleSelectFile}
          onSyllabusChange={setSyllabusText}
          onMinutesChange={setAvailableMinutes}
          onModeChange={setStudyMode}
          onRetrievalChange={setRetrievalStrategy}
          onGenerate={() => void handleGenerate()}
          onLoadDemo={() => void handleLoadDemo()}
        />

        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}

        {activePlan && (
          <section className="workspace" aria-label="Study plan">
            <section className="summary-bar">
              <div className="metric-strip">
                <div className="metric-cell">
                  <span className="metric-label">Deck</span>
                  <strong className="metric-value" style={{ fontSize: "0.95rem" }}>
                    {activePlan.title}
                  </strong>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Allocated Time</span>
                  <strong className="metric-value" data-testid="summary-allocated-minutes">
                    {activePlan.total_allocated_minutes} / {activePlan.available_minutes} min
                  </strong>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Completion</span>
                  <strong className="metric-value" data-testid="summary-completion-pct">
                    {activePlan.completion_pct}%
                  </strong>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Skipped / Deferred</span>
                  <strong className="metric-value" style={{ fontSize: "0.95rem" }}>
                    {skippedCount} skipped, {deferredCount} deferred
                  </strong>
                </div>
              </div>

              <div className="rebudget-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-testid="rebudget-btn"
                  disabled={loading}
                  onClick={() => void handleRebudget()}
                >
                  Rebudget to {availableMinutes} min
                </button>

                <div className="segmented-tabs" role="tablist" aria-label="Study plan views">
                  <button
                    type="button"
                    role="tab"
                    data-testid="tab-phases"
                    aria-selected={activeTab === "phases"}
                    className={activeTab === "phases" ? "active" : ""}
                    onClick={() => setActiveTab("phases")}
                  >
                    Phased Plan ({activePlan.phases.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="tab-slides"
                    aria-selected={activeTab === "slides"}
                    className={activeTab === "slides" ? "active" : ""}
                    onClick={() => setActiveTab("slides")}
                  >
                    Slide Depth Matrix ({activePlan.slide_analyses.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="tab-export"
                    aria-selected={activeTab === "export"}
                    className={activeTab === "export" ? "active" : ""}
                    onClick={() => setActiveTab("export")}
                  >
                    Export
                  </button>
                </div>
              </div>
            </section>

            {activeTab === "phases" && (
              <PhaseTimeline
                phases={activePlan.phases}
                lowConfidenceIds={activePlan.low_confidence_phase_ids}
                onToggleComplete={(id, done) => void handleToggleComplete(id, done)}
                onConfidenceChange={(id, rating) => void handleConfidenceChange(id, rating)}
              />
            )}

            {activeTab === "slides" && <SlideDepthMatrix slides={activePlan.slide_analyses} />}

            {activeTab === "export" && <ExportPanel planId={activePlan.id} />}
          </section>
        )}
      </div>
    </AppShell>
  );
}
