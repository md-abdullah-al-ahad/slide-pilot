import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Calculator, Check, CheckCircle2, Clock, Hourglass, TrendingUp } from "lucide-react";
import type { Course, CourseDocument } from "../api/courses";
import { questionKinds } from "../api/exams";
import type { AnalysisResult, QuestionKind } from "../api/exams";
import { listRoadmaps, readRoadmap, saveTask } from "../api/preparation";
import type { Roadmap, Task } from "../api/preparation";
import type { FinalSection } from "../CourseLibraryPage";

interface OverviewProps {
  course: Course;
  documents: CourseDocument[] | null;
  analysis: AnalysisResult | null;
  onNavigate: (section: FinalSection) => void;
}

const dateLabel = (day: string) =>
  new Date(day + "T12:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

function priorityBand(score: number): { label: "High" | "Medium" | "Low"; cls: string } {
  if (score >= 65) return { label: "High", cls: "bg-tertiary-fixed text-on-tertiary-fixed-variant" };
  if (score >= 40) return { label: "Medium", cls: "bg-primary-fixed text-on-primary-fixed-variant" };
  return { label: "Low", cls: "bg-surface-container text-on-surface-variant" };
}

function formatDurationMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h 00m` : `${h}h ${String(m).padStart(2, "0")}m`;
}

export function StitchCourseOverview({
  course,
  documents,
  analysis,
  onNavigate,
}: OverviewProps) {
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listRoadmaps(course.id)
      .then((revs) => {
        if (!active || revs.length === 0) {
          setRoadmap(null);
          return;
        }
        return readRoadmap(course.id, revs[0].id).then((loaded) => {
          if (active) setRoadmap(loaded);
        });
      })
      .catch(() => {
        if (active) setRoadmap(null);
      });
    return () => {
      active = false;
    };
  }, [course.id]);

  const courseCode = useMemo(() => {
    const withCode = analysis?.papers.find((paper) => paper.course_code);
    return withCode?.course_code;
  }, [analysis]);

  const daysRemaining = useMemo(() => {
    if (!roadmap) return null;
    return Math.max(
      0,
      Math.round((Date.parse(roadmap.revision.settings.exam_date) - Date.parse(roadmap.today)) / 86400000),
    );
  }, [roadmap]);

  const studyHoursRemaining = useMemo(() => {
    if (!roadmap) return null;
    return Math.round((roadmap.overview.remaining_minutes / 60) * 10) / 10;
  }, [roadmap]);

  const progressMap = useMemo(() => {
    const map = new Map<string, string>();
    if (roadmap) {
      for (const entry of roadmap.task_progress) {
        if (entry.revision_id === roadmap.revision.id) {
          map.set(entry.task.id, entry.status);
        }
      }
    }
    return map;
  }, [roadmap]);

  const todayPlan = useMemo(() => {
    if (!roadmap) return { date: null as string | null, tasks: [] as Task[] };
    const day =
      roadmap.revision.schedule.days.find((d) => d.date >= roadmap.today && d.tasks.length > 0) ??
      roadmap.revision.schedule.days[0];
    return { date: day?.date ?? null, tasks: day?.tasks ?? [] };
  }, [roadmap]);

  const todayCompletedCount = todayPlan.tasks.filter((t) => progressMap.get(t.id) === "completed").length;
  const todayTotalMinutes = todayPlan.tasks.reduce((sum, t) => sum + t.minutes, 0);

  const upcomingTasks = useMemo(() => {
    if (!roadmap) return [];
    const seen = new Set(todayPlan.tasks.map((t) => t.id));
    return roadmap.revision.schedule.days
      .filter((d) => d.date >= roadmap.today)
      .flatMap((d) => d.tasks)
      .filter((t) => !seen.has(t.id) && progressMap.get(t.id) !== "completed")
      .slice(0, 4);
  }, [roadmap, todayPlan.tasks, progressMap]);

  const topicRows = useMemo(() => {
    if (!analysis) return [];
    const topicNames = new Map(analysis.topics.map((t) => [t.id, t.title]));
    const historyByTopic = new Map(analysis.history.topic_history.map((h) => [h.topic_id, h]));
    const roadmapTopics = new Map((roadmap?.topics ?? []).map((t) => [t.topic_id, t]));
    const scheduledTopics = new Map(
      (roadmap?.revision.schedule.topics ?? []).map((t) => [t.id, t]),
    );
    const totalOffered = Math.max(1, analysis.history.offered_marks);
    const totalPapers = Math.max(1, analysis.history.frequency_papers);

    return analysis.topic_assessments.slice(0, 8).map((row) => {
      const hist = historyByTopic.get(row.topic_id);
      const rmTopic = roadmapTopics.get(row.topic_id);
      const sched = scheduledTopics.get(row.topic_id);
      const marksPct = hist && analysis.history.marks_papers > 0
        ? Math.round((hist.offered_marks / totalOffered) * 100)
        : null;
      const recurrence = hist ? `${hist.papers}/${totalPapers} papers` : `0/${totalPapers} papers`;

      let prepStatus: "Completed" | "In Progress" | "Not Started" = "Not Started";
      if (rmTopic?.completed || sched?.status === "completed") prepStatus = "Completed";
      else if ((rmTopic?.confidence ?? 0) > 0 || (sched?.credited_minutes ?? 0) > 0) prepStatus = "In Progress";

      return {
        id: row.topic_id,
        title: topicNames.get(row.topic_id) ?? row.topic_id,
        priority: row.preparation_priority,
        marksPct,
        recurrence,
        prepStatus,
      };
    });
  }, [analysis, roadmap]);

  const distributionBars = useMemo(() => {
    if (!analysis) return [];
    const entries = Object.entries(analysis.history.question_types)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, [, count]) => sum + count, 0);
    if (total === 0) return [];
    const colors = ["bg-primary-container", "bg-secondary-container", "bg-outline-variant", "bg-surface-dim"];
    return entries.slice(0, 4).map(([kind, count], idx) => ({
      kind,
      label: questionKinds[kind as QuestionKind] ?? kind,
      pct: Math.round((count / total) * 100),
      colorClass: colors[idx % colors.length],
    }));
  }, [analysis]);

  const roadmapPct = useMemo(() => {
    if (!roadmap || roadmap.overview.total_tasks === 0) return 0;
    return Math.round((roadmap.overview.completed_tasks / roadmap.overview.total_tasks) * 100);
  }, [roadmap]);

  const completedTopicsCount = roadmap?.overview.completed_topics ?? 0;
  const totalTopicsCount = analysis?.topics.length ?? roadmap?.overview.total_topics ?? 0;
  const attemptedQuestionsCount = roadmap?.overview.attempted_questions ?? 0;
  const totalBankCount = analysis?.questions.length ?? 0;

  async function toggleTodayTask(task: Task, checked: boolean) {
    if (!roadmap) return;
    setBusyTaskId(task.id);
    try {
      const updated = await saveTask(
        course.id,
        roadmap.revision.id,
        task.id,
        checked ? "completed" : "pending",
        task.minutes,
      );
      setRoadmap(updated);
    } finally {
      setBusyTaskId(null);
    }
  }

  return (
    <div className="flex flex-col w-full">
      {/* 1. Course Heading */}
      <section className="course-overview-heading">
        <div className="flex flex-col gap-1 min-w-0">
          {courseCode && <span className="course-code">{courseCode}</span>}
          <h1>{course.name}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-sm text-on-surface-variant tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-primary" />
              {daysRemaining !== null ? (
                <>
                  <strong className="font-semibold text-on-surface">{daysRemaining}</strong> days remaining
                </>
              ) : (
                <span>No exam date scheduled</span>
              )}
            </span>
            <span className="text-outline-variant">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Hourglass className="w-4 h-4 text-on-surface-variant" />
              {studyHoursRemaining !== null ? (
                <>
                  <strong className="font-semibold text-on-surface">{studyHoursRemaining}</strong> study hours available
                </>
              ) : (
                <span>{documents?.length ?? 0} course source{(documents?.length ?? 0) === 1 ? "" : "s"}</span>
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!analysis ? (
            <button
              type="button"
              onClick={() => onNavigate("documents")}
              className="btn btn-primary"
            >
              <span>{documents?.length ? "Run exam analysis" : "Upload course documents"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate("roadmap")}
              className="btn btn-primary"
            >
              <span>{roadmap ? "Continue preparation" : "Build a study roadmap"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>

      {/* 2. Preparation Progress Strip */}
      <section className="py-4 border-b border-outline-variant/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4 flex-1 max-w-md">
          <div className="w-full h-2 bg-surface-container-highest rounded-full overflow-hidden">
            <div
              className="h-full bg-primary-container rounded-full transition-all duration-500"
              style={{ width: `${roadmapPct}%` }}
            />
          </div>
          <span className="text-sm font-semibold text-on-surface tabular-nums shrink-0">
            {roadmapPct}%
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-on-surface-variant tabular-nums">
          <span>
            <strong className="font-semibold text-on-surface">{roadmapPct}%</strong> study roadmap completed
          </span>
          <span className="text-outline-variant hidden sm:inline">·</span>
          <span>
            <strong className="font-semibold text-on-surface">
              {completedTopicsCount} of {totalTopicsCount}
            </strong>{" "}
            topics completed
          </span>
          <span className="text-outline-variant hidden sm:inline">·</span>
          <span>
            <strong className="font-semibold text-on-surface">
              {attemptedQuestionsCount} of {totalBankCount}
            </strong>{" "}
            historical questions practiced
          </span>
        </div>
      </section>

      {/* 3. Main Two-Column Asymmetric Layout (65% Left / 35% Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 py-6">
        {/* Left Column: Primary Focal Point (8 of 12 cols) */}
        <div className="lg:col-span-8 flex flex-col gap-8 min-w-0">
          {/* Today's Study Plan */}
          <section className="flex flex-col">
            <div className="flex items-baseline justify-between mb-4">
              <div className="flex items-baseline gap-2">
                <h2 className="text-lg font-semibold tracking-[-0.01em] text-on-surface">
                  Today&apos;s study plan
                </h2>
                {todayPlan.tasks.length > 0 && (
                  <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                    {todayCompletedCount} of {todayPlan.tasks.length} completed
                  </span>
                )}
              </div>
              {todayPlan.tasks.length > 0 && (
                <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                  Total: {formatDurationMinutes(todayTotalMinutes)}
                </span>
              )}
            </div>

            {todayPlan.tasks.length > 0 ? (
              <div className="flex flex-col divide-y divide-outline-variant/50 border-t border-b border-outline-variant/60 bg-surface-container-lowest rounded-xl overflow-hidden">
                {todayPlan.tasks.map((task) => {
                  const checked = progressMap.get(task.id) === "completed";
                  const chipStyle =
                    task.depth === "deep_dive"
                      ? "bg-primary-fixed text-on-primary-fixed-variant"
                      : task.kind === "practice" || task.kind === "mock_exam"
                        ? "bg-surface-container text-on-surface-variant"
                        : "bg-surface-container-high text-on-surface-variant";
                  return (
                    <label
                      key={task.id}
                      className="group flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-surface-container-low/60 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={checked}
                          disabled={busyTaskId === task.id}
                          onChange={(e) => void toggleTodayTask(task, e.target.checked)}
                        />
                        <div
                          className={[
                            "w-4 h-4 rounded-sm border flex items-center justify-center transition-colors shrink-0",
                            checked
                              ? "bg-primary-container border-primary-container text-on-primary"
                              : "border-outline bg-surface-container-lowest",
                          ].join(" ")}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                        </div>
                        <span
                          className={[
                            "text-sm font-semibold truncate transition-colors",
                            checked ? "line-through text-on-surface-variant" : "text-on-surface",
                          ].join(" ")}
                        >
                          {task.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <span className={`px-2 py-0.5 rounded-lg text-xs font-medium capitalize ${chipStyle}`}>
                          {(task.depth ?? task.kind).replaceAll("_", " ")}
                        </span>
                        <span className="text-sm text-on-surface-variant tabular-nums w-14 text-right">
                          {formatDurationMinutes(task.minutes)}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="border border-outline-variant/60 bg-surface-container-lowest rounded-xl p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[14px] font-semibold text-on-surface">
                    No active daily roadmap yet
                  </div>
                  <p className="text-sm text-on-surface-variant mt-0.5">
                    {analysis
                      ? "Set your exam date and daily availability to generate prioritized daily study blocks."
                      : "Upload a syllabus and run analysis first to build a prioritized study roadmap."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(analysis ? "roadmap" : "documents")}
                  className="btn btn-secondary btn-sm shrink-0"
                >
                  {analysis ? "Open Study roadmap" : "Open Documents"}
                </button>
              </div>
            )}
          </section>

          {/* Topic Priorities Table */}
          <section className="flex flex-col">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="text-lg font-semibold tracking-[-0.01em] text-on-surface">
                Topic priorities
              </h2>
              <span className="text-xs font-medium text-on-surface-variant">
                By preparation priority
              </span>
            </div>

            {topicRows.length > 0 ? (
              <div className="w-full overflow-x-auto border-t border-b border-outline-variant/60 bg-surface-container-lowest rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-outline-variant/60">
                      <th className="py-2.5 px-4 text-xs font-medium uppercase tracking-wider text-on-surface-variant">
                        Topic name
                      </th>
                      <th className="py-2.5 px-4 text-xs font-medium uppercase tracking-wider text-on-surface-variant">
                        Examination priority
                      </th>
                      <th className="py-2.5 px-4 text-xs font-medium uppercase tracking-wider text-on-surface-variant text-right">
                        Historical marks
                      </th>
                      <th className="py-2.5 px-4 text-xs font-medium uppercase tracking-wider text-on-surface-variant text-right">
                        Question recurrence
                      </th>
                      <th className="py-2.5 px-4 text-xs font-medium uppercase tracking-wider text-on-surface-variant text-right">
                        Preparation status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/50 text-sm">
                    {topicRows.map((row) => {
                      const band = priorityBand(row.priority);
                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-surface-container-low/50 transition-colors"
                        >
                          <td className="py-2.5 px-4 font-semibold text-on-surface">{row.title}</td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-medium ${band.cls}`}
                            >
                              {band.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-on-surface">
                            {row.marksPct !== null ? `${row.marksPct}%` : "—"}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-on-surface-variant">
                            {row.recurrence}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {row.prepStatus === "Completed" ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-on-surface">
                                <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                                Completed
                              </span>
                            ) : row.prepStatus === "In Progress" ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                                <span className="w-1.5 h-1.5 rounded-full bg-primary-container" />
                                In Progress
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
                                <span className="w-1.5 h-1.5 rounded-full bg-outline" />
                                Not Started
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="border border-outline-variant/60 bg-surface-container-lowest rounded-xl p-5 text-sm text-on-surface-variant">
                No analyzed syllabus topics available yet. Run course analysis in Documents to inspect examination priority weights.
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Secondary Context (4 of 12 cols) */}
        <div className="lg:col-span-4 lg:border-l lg:border-outline-variant/60 lg:pl-8 flex flex-col gap-8 min-w-0">
          {/* Examination Insights */}
          <section className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-semibold tracking-[-0.01em] text-on-surface">
                Examination insights
              </h2>
              <span className="text-xs font-medium uppercase tracking-wider text-on-surface-variant">
                {analysis ? `${analysis.papers.length}-paper archive` : "Archive"}
              </span>
            </div>

            {analysis ? (
              <ul className="flex flex-col gap-2.5 text-sm text-on-surface-variant leading-relaxed">
                {analysis.insight && (
                  <li className="flex items-start gap-2">
                    <TrendingUp className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                    <span>{analysis.insight.text}</span>
                  </li>
                )}
                {analysis.history.structure_inference && (
                  <li className="flex items-start gap-2">
                    <Calculator className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                    <span>{analysis.history.structure_inference}</span>
                  </li>
                )}
                {!analysis.insight && !analysis.history.structure_inference && (
                  <li className="flex items-start gap-2">
                    <TrendingUp className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                    <span>
                      <strong className="font-semibold text-on-surface">
                        {analysis.families.length} recurring question families
                      </strong>{" "}
                      verified across {analysis.history.frequency_papers} eligible examination papers.
                    </span>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-sm text-on-surface-variant">
                Insights and paper structures appear once past examination papers are analyzed.
              </p>
            )}

            {/* Question Type Distribution */}
            {distributionBars.length > 0 && (
              <div className="pt-3 border-t border-outline-variant/50 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs font-medium text-on-surface-variant">
                  <span>Question type distribution</span>
                  <span className="tabular-nums">100%</span>
                </div>
                <div className="w-full h-2.5 rounded-full overflow-hidden flex gap-0.5 bg-surface-container-highest">
                  {distributionBars.map((bar) => (
                    <div
                      key={bar.kind}
                      className={`h-full ${bar.colorClass}`}
                      style={{ width: `${bar.pct}%` }}
                      title={`${bar.label} ${bar.pct}%`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium tabular-nums pt-1">
                  {distributionBars.map((bar) => (
                    <span key={bar.kind} className="inline-flex items-center gap-1.5 text-on-surface">
                      <span className={`w-2 h-2 rounded-full ${bar.colorClass}`} />
                      {bar.label} <span className="text-on-surface-variant">{bar.pct}%</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Upcoming Preparation */}
          <section className="flex flex-col gap-3 pt-4 border-t border-outline-variant/60">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-semibold tracking-[-0.01em] text-on-surface">
                Upcoming preparation
              </h2>
              <button
                type="button"
                onClick={() => onNavigate("roadmap")}
                className="text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                View roadmap
              </button>
            </div>

            {upcomingTasks.length > 0 ? (
              <div className="flex flex-col divide-y divide-outline-variant/50">
                {upcomingTasks.map((task) => (
                  <div key={task.id} className="py-2.5 flex items-baseline justify-between gap-4">
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-medium uppercase tracking-wider text-primary">
                        {dateLabel(task.date)}
                      </span>
                      <span className="text-sm font-semibold text-on-surface truncate mt-0.5">
                        {task.title}
                      </span>
                    </div>
                    <span className="text-xs font-medium text-on-surface-variant tabular-nums shrink-0">
                      {formatDurationMinutes(task.minutes)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-on-surface-variant">
                {roadmap
                  ? "All remaining tasks are listed in Today's study plan."
                  : "Upcoming study sessions and scheduled mocks will appear here once generated."}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
