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
    <section className="card upload-panel">
      <div className="panel-header">
        <div>
          <h2>1. Lecture Deck & Study Budget</h2>
          <p className="muted">
            Upload a lecture deck (.pdf, .md, .txt) or load the built-in Adversarial Search demo.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="load-demo-btn"
          disabled={loading}
          onClick={onLoadDemo}
        >
          Load Sample AI Deck (15 Slides)
        </button>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="deck-file">Lecture Slide File</label>
          <input
            id="deck-file"
            type="file"
            accept=".pdf,.md,.markdown,.txt"
            data-testid="upload-file-input"
            onChange={handleFile}
          />
          {selectedFile && <span className="file-pill">Selected: {selectedFile.name}</span>}
          {selectedDocumentName && (
            <div className="library-deck-selection">
              <span className="file-pill">Course library: {selectedDocumentName}</span>
              <button type="button" className="btn btn-secondary" onClick={onClearDocument}>
                Remove selection
              </button>
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor="syllabus-topics">Optional Syllabus / CT Topics (one per line)</label>
          <textarea
            id="syllabus-topics"
            rows={3}
            data-testid="syllabus-input"
            placeholder="e.g. Alpha-Beta pruning&#10;Minimax complexity O(b^m)"
            value={syllabusText}
            onChange={(e) => onSyllabusChange(e.target.value)}
          />
        </div>
      </div>

      <div className="controls-row">
        <div className="field">
          <label htmlFor="minutes-slider">
            Available Study Time: <strong>{availableMinutes} min</strong>
          </label>
          <input
            id="minutes-slider"
            type="range"
            min={15}
            max={240}
            step={5}
            data-testid="minutes-slider"
            value={availableMinutes}
            onChange={(e) => onMinutesChange(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="mode-select">Study Mode</label>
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
          <label htmlFor="retrieval-select">RAG Retrieval Strategy</label>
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

        <div className="field action-field">
          <button
            type="button"
            className="btn btn-primary"
            data-testid="generate-plan-btn"
            disabled={loading || (!selectedFile && !selectedDocumentName)}
            onClick={onGenerate}
          >
            {loading ? "Generating..." : "Generate Phased Plan"}
          </button>
        </div>
      </div>
    </section>
  );
}
