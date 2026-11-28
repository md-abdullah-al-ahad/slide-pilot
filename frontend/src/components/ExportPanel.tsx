import { useEffect, useState } from "react";
import { exportPlanText } from "../api/client";

interface ExportPanelProps {
  planId: string;
}

export function ExportPanel({ planId }: ExportPanelProps) {
  const [format, setFormat] = useState("markdown");
  const [preview, setPreview] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    exportPlanText(planId, format)
      .then((text) => {
        if (active) setPreview(text);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [planId, format]);

  const handleDownload = () => {
    const ext = format === "markdown" ? "md" : format;
    const blob = new Blob([preview], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `study-plan-${planId}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="export-panel" aria-labelledby="ct-export-heading">
      <div className="toolbar-between">
        <div>
          <h3 id="ct-export-heading">Export Study Plan</h3>
          <p className="muted">
            Download as Markdown notes, structured JSON, or an .ics calendar schedule.
          </p>
        </div>

        <div className="export-controls">
          <select
            data-testid="export-format-select"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          >
            <option value="markdown">Markdown (.md)</option>
            <option value="json">JSON (.json)</option>
            <option value="ics">Calendar Schedule (.ics)</option>
          </select>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="export-download-btn"
            disabled={!preview}
            onClick={handleDownload}
          >
            Download
          </button>
        </div>
      </div>

      {error && <p className="error-banner">{error}</p>}
      <pre className="export-preview" data-testid="export-preview">
        {preview}
      </pre>
    </section>
  );
}
