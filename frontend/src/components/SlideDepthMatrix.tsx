import type { SlideAnalysis } from "../api/types";

interface SlideDepthMatrixProps {
  slides: SlideAnalysis[];
}

export function SlideDepthMatrix({ slides }: SlideDepthMatrixProps) {
  return (
    <section aria-labelledby="slide-matrix-heading">
      <div className="section-header">
        <h3 id="slide-matrix-heading">Slide-by-Slide Study Depth & Time Budget</h3>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Slide Title</th>
              <th>Depth Tier</th>
              <th className="num-col">Allocated</th>
              <th className="num-col">Density</th>
              <th className="num-col">Syllabus Match</th>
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
                <td className="tabular muted">{slide.slide_no}</td>
                <td>
                  {slide.title}
                  {slide.deferred && <span className="pill-deferred">Deferred</span>}
                </td>
                <td>
                  <span className={`badge badge-${slide.depth_tier}`}>{slide.depth_tier}</span>
                </td>
                <td className="num-col">
                  <strong>{slide.allocated_minutes} min</strong>
                  <span className="muted"> (rec {slide.recommended_minutes}m)</span>
                </td>
                <td className="num-col">
                  <span className="score-cell">
                    <span className="meter-bar" aria-hidden="true">
                      <span style={{ width: `${Math.round(slide.density_score * 100)}%` }} />
                    </span>
                    {Math.round(slide.density_score * 100)}%
                  </span>
                </td>
                <td className="num-col">
                  <span className="score-cell">
                    <span className="meter-bar" aria-hidden="true">
                      <span style={{ width: `${Math.round(slide.syllabus_score * 100)}%` }} />
                    </span>
                    {Math.round(slide.syllabus_score * 100)}%
                  </span>
                </td>
                <td>
                  <span className="reason-tags">
                    {slide.reason_tags.map((tag) => (
                      <span key={tag} className="reason-tag">{tag.replaceAll("_", " ")}</span>
                    ))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
