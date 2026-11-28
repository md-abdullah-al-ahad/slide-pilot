import { ArrowRight, Clock, UploadCloud } from "lucide-react";
import type { ChangeEvent } from "react";

interface DeckUploadProps {
  selectedFile: File | null;
  selectedDocumentName?: string;
  onClearDocument: () => void;
  syllabusText: string;
  availableMinutes: number;
  studyMode: string;
  retrievalStrategy: string;
  loading: boolean;
  onFileChange: (file: File | null) => void;
  onSyllabusChange: (value: string) => void;
  onMinutesChange: (minutes: number) => void;
  onModeChange: (mode: string) => void;
  onRetrievalChange: (strategy: string) => void;
  onGenerate: () => void;
  onLoadDemo: () => void;
}

export function DeckUpload({
  selectedFile,
  selectedDocumentName,
  onClearDocument,
  syllabusText,
  availableMinutes,
  studyMode,
  retrievalStrategy,
  loading,
  onFileChange,
  onSyllabusChange,
  onMinutesChange,
  onModeChange,
  onRetrievalChange,
  onGenerate,
  onLoadDemo,
}: DeckUploadProps) {
  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    onFileChange(file);
  };

  return (
    <section className="upload-panel" aria-label="Lecture deck and study budget">
      <div className="ct-setup-grid">
        <div className="ct-materials">
          <div className="upload-header">
            <h2>Lecture material</h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-testid="load-demo-btn"
              disabled={loading}
              onClick={onLoadDemo}
            >
              Try the sample deck <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
          <label className="ct-file-picker">
            <input
              type="file"
              accept=".pdf,.md,.markdown,.txt"
              aria-label="Lecture slide file"
              data-testid="upload-file-input"
              onChange={handleFile}
            />
            <span className="ct-file-icon"><UploadCloud size={22} aria-hidden="true" /></span>
            <strong>{selectedFile?.name ?? (selectedDocumentName ? "Choose another deck" : "Choose a lecture deck")}</strong>
            <span>PDF, Markdown or plain text</span>
          </label>
          {selectedDocumentName && (
            <div className="library-deck-selection">
              <span className="file-pill">Course library: {selectedDocumentName}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClearDocument}>
                Remove selection
              </button>
            </div>
          )}
          <div className="field">
            <label htmlFor="syllabus-topics">Syllabus or CT topics <span className="field-optional">Optional</span></label>
            <textarea
              id="syllabus-topics"
              rows={2}
              data-testid="syllabus-input"
              placeholder="Add one topic per line"
              value={syllabusText}
              onChange={(e) => onSyllabusChange(e.target.value)}
            />
          </div>
        </div>

        <div className="ct-budget">
          <div className="ct-budget-header">
            <Clock size={20} aria-hidden="true" />
            <label htmlFor="minutes-slider">Available study time</label>
          </div>
          <div className="ct-budget-value" aria-hidden="true">
            {availableMinutes}<span>min</span>
          </div>
          <input
            id="minutes-slider"
            type="range"
            min={15}
            max={240}
            step={5}
            data-testid="minutes-slider"
            value={availableMinutes}
            aria-valuetext={`${availableMinutes} minutes`}
            onChange={(e) => onMinutesChange(Number(e.target.value))}
          />
          <div className="ct-budget-scale" aria-hidden="true"><span>15 min</span><span>4 hr</span></div>

          <div className="field">
            <label htmlFor="mode-select">Study mode</label>
            <select
              id="mode-select"
              data-testid="mode-select"
              value={studyMode}
              onChange={(e) => onModeChange(e.target.value)}
            >
              <option value="quick_cram">Quick Cram (Peak Slides)</option>
              <option value="ct_prep">CT Prep (Balanced)</option>
              <option value="deep_mastery">Deep Mastery (Full Retention)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="retrieval-select">Retrieval strategy</label>
            <select
              id="retrieval-select"
              data-testid="retrieval-select"
              value={retrievalStrategy}
              onChange={(e) => onRetrievalChange(e.target.value)}
            >
              <option value="bm25">BM25 Lexical</option>
              <option value="hybrid">Hybrid (BM25 + Char N-gram)</option>
            </select>
          </div>
        </div>
      </div>
      <div className="ct-setup-actions">
        <button
          type="button"
          className="btn btn-primary"
          data-testid="generate-plan-btn"
          disabled={loading || (!selectedFile && !selectedDocumentName)}
          onClick={onGenerate}
        >
          {loading ? "Generating…" : "Generate Phased Plan"} <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
