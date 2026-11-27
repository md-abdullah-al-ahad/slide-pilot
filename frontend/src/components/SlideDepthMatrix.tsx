import type { SlideAnalysis } from "../api/types";

interface SlideDepthMatrixProps {
  slides: SlideAnalysis[];
}

export function SlideDepthMatrix({ slides }: SlideDepthMatrixProps) {
  return (
    <div className="card">
      <h3>Slide-by-Slide Study Depth & Time Budget</h3>
      <div className="table-wrap">
        <table className="slide-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Slide Title</th>
              <th>Depth Tier</th>
              <th>Allocated</th>
              <th>Density</th>
              <th>Syllabus Match</th>
              <th>Rule Signals</th>
            </tr>
          </thead>
          <tbody>
            {slides.map((slide) => (
              <tr
                key={slide.slide_no}
                data-testid={`slide-row-${slide.slide_no}`}
                className={slide.deferred ? "row-deferred" : ""}
              >
                <td>{slide.slide_no}</td>
                <td>
                  {slide.title}
                  {slide.deferred && <span className="pill pill-deferred">Deferred</span>}
                </td>
                <td>
                  <span className={`badge badge-${slide.depth_tier}`}>{slide.depth_tier}</span>
                </td>
                <td>
                  <strong>{slide.allocated_minutes} min</strong>
                  <span className="muted"> (rec {slide.recommended_minutes}m)</span>
                </td>
                <td>{Math.round(slide.density_score * 100)}%</td>
                <td>{Math.round(slide.syllabus_score * 100)}%</td>
                <td>{slide.reason_tags.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
