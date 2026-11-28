import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { AnalysisResult } from "@/api/exams";
import {
  createMock,
  createPractice,
  getBlueprint,
  getExam,
  listExams,
  startSession,
  type GeneratedExam,
  type PaperOrigin,
} from "@/api/simulation";
import { RequestError } from "@/components/shared/WorkspaceState";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AnalysisPicker,
  AnalysisState,
} from "@/features/final-exam/AnalysisState";
import {
  ActionLink,
  CheckField,
  ExamHeader,
  ExamLoading,
  ExamSection,
  Message,
  Pick,
  TextField,
  disclosureClass,
  gridFields,
} from "@/features/final-exam/ExamUi";
import { dateLabel, examPath, humanize } from "@/features/final-exam/paths";
import { sessionQuery, sessionsQuery } from "@/features/final-exam/queries";
import { useAnalysis } from "@/features/final-exam/useAnalysis";
import { BlueprintView } from "./BlueprintView";
import { SessionWorkspace } from "./SessionWorkspace";

const origins: Record<PaperOrigin, string> = {
  original_paper: "Original past paper",
  topic_practice: "Topic practice",
  family_practice: "Question-family practice",
  weak_topics_practice: "Weak-topic practice",
  high_priority_practice: "High-priority practice",
  mixed_practice: "Mixed-topic practice",
  historical_mock: "Historical mock",
  ai_mock: "AI-generated mock",
  practice_fallback: "Practice fallback",
};

const tabs = {
  blueprint: "Blueprint",
  practice: "Historical practice",
  mocks: "Mock examinations",
  history: "Attempt history",
};
const practiceKinds = {
  original_paper: origins.original_paper,
  topic: origins.topic_practice,
  family: origins.family_practice,
  weak_topics: origins.weak_topics_practice,
  high_priority: origins.high_priority_practice,
  mixed: origins.mixed_practice,
};
const examKey = (course: string, id: string) => [
  "simulations",
  course,
  "exam",
  id,
];
const examsKey = (course: string) => ["simulations", course, "exams"];

export function PracticeWorkspace({ course }: { course: string }) {
  const [params] = useSearchParams();
  const session = params.get("session");
  const exam = params.get("exam");
  if (session)
    return <SessionWorkspace course={course} id={session} key={session} />;
  if (exam) return <SavedExam course={course} id={exam} key={exam} />;
  return <PracticeHome course={course} />;
}

function PracticeHome({ course }: { course: string }) {
  const [params, setParams] = useSearchParams();
  const model = useAnalysis(course);
  const view = params.get("view") ?? "blueprint";
  const selected = Object.hasOwn(tabs, view) ? view : "blueprint";
  return (
    <>
      <ExamHeader
        title="Exam Practice"
        meta={model.result.data?.syllabus_title}
      >
        <ActionLink to={examPath(course, "final", { analysis: model.id })}>
          Final Exam overview
        </ActionLink>
      </ExamHeader>
      <Tabs
        value={selected}
        onValueChange={(value) => {
          const next = new URLSearchParams(params);
          next.set("view", value);
          setParams(next);
        }}
        className="gap-4"
      >
        <TabsList
          variant="line"
          aria-label="Exam practice views"
          className="h-auto! max-w-full flex-wrap justify-start gap-y-2"
        >
          {Object.entries(tabs).map(([value, label]) => (
            <TabsTrigger value={value} key={value} className="h-8! flex-none">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {selected === "history" ? (
          <TabsContent value="history">
            <History course={course} />
          </TabsContent>
        ) : model.result.data ? (
          <>
            <AnalysisPicker model={model} />
            <PracticeViews
              key={model.id}
              course={course}
              id={model.id}
              analysis={model.result.data}
            />
          </>
        ) : (
          <AnalysisState course={course} model={model} />
        )}
      </Tabs>
    </>
  );
}

function PracticeViews({
  course,
  id,
  analysis,
}: {
  course: string;
  id: string;
  analysis: AnalysisResult;
}) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const blueprint = useQuery({
    queryKey: ["simulations", course, "blueprint", id],
    queryFn: () => getBlueprint(course, id),
  });
  function open(exam: GeneratedExam) {
    client.setQueryData(examKey(course, exam.id), exam);
    void client.invalidateQueries({ queryKey: examsKey(course) });
  }
  const practice = useMutation({
    mutationFn: (input: Parameters<typeof createPractice>[1]) =>
      createPractice(course, input),
    onSuccess: open,
  });
  const mock = useMutation({
    mutationFn: (input: Parameters<typeof createMock>[1]) =>
      createMock(course, input),
    onSuccess: open,
  });
  function showExam(exam: GeneratedExam) {
    void navigate(
      examPath(course, "practice", { analysis: id, exam: exam.id }),
    );
  }
  const busy = practice.isPending || mock.isPending;
  function blueprintState() {
    return blueprint.isError ? (
      <RequestError
        message={blueprint.error.message}
        retry={() => void blueprint.refetch()}
      />
    ) : (
      <ExamLoading label="Loading blueprint" />
    );
  }
  return (
    <>
      <TabsContent value="blueprint">
        {blueprint.data ? (
          <BlueprintView
            course={course}
            blueprint={blueprint.data}
            topics={analysis.topics}
          />
        ) : (
          blueprintState()
        )}
      </TabsContent>
      <TabsContent value="practice">
        <PracticeForm
          analysis={analysis}
          id={id}
          pending={busy}
          error={practice.error?.message}
          onSave={(input) => practice.mutate(input, { onSuccess: showExam })}
        />
      </TabsContent>
      <TabsContent value="mocks">
        {blueprint.data ? (
          <ExamSection title="Mock examinations">
            <Message>
              Blueprint · {blueprint.data.title}
              {blueprint.data.duration_minutes
                ? ` · ${blueprint.data.duration_minutes} min`
                : ""}
              {blueprint.data.total_marks !== null
                ? ` · ${blueprint.data.total_marks} marks`
                : ""}
            </Message>
            {blueprint.data.source_kind === "insufficient" && (
              <div>
                <ActionLink
                  to={examPath(course, "practice", {
                    analysis: id,
                    view: "blueprint",
                  })}
                >
                  Review or adjust blueprint
                </ActionLink>
              </div>
            )}
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (busy) return;
                const input = new FormData(event.currentTarget);
                const mode =
                  (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
                    "value",
                  ) === "ai_mock"
                    ? "ai_mock"
                    : "historical_mock";
                mock.mutate(
                  {
                    analysis_id: id,
                    blueprint_id: blueprint.data.id,
                    mode,
                    use_model: mode === "ai_mock",
                    allow_practice_fallback: input.has("fallback"),
                  },
                  { onSuccess: showExam },
                );
              }}
            >
              <CheckField name="fallback" defaultChecked disabled={busy}>
                Offer a practice set if a valid mock cannot be generated
              </CheckField>
              <Message>
                Historical mocks use past questions. AI-generated mocks require
                a configured provider. Both are preparation materials based on
                the chosen blueprint.
              </Message>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  value="historical_mock"
                  disabled={busy}
                >
                  Generate historical mock
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  value="ai_mock"
                  disabled={busy}
                >
                  Generate AI mock
                </Button>
              </div>
              {mock.isPending && (
                <p
                  role="status"
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <Spinner aria-hidden="true" /> Generating examination…
                </p>
              )}
              {mock.isError && <Message error>{mock.error.message}</Message>}
            </form>
          </ExamSection>
        ) : (
          blueprintState()
        )}
      </TabsContent>
    </>
  );
}

function PracticeForm({
  analysis,
  id,
  pending,
  error,
  onSave,
}: {
  analysis: AnalysisResult;
  id: string;
  pending: boolean;
  error?: string;
  onSave: (input: Parameters<typeof createPractice>[1]) => void;
}) {
  const [params] = useSearchParams();
  type Kind = keyof typeof practiceKinds;
  const initial = params.get("kind") as Kind;
  const [kind, setKind] = useState<Kind>(
    Object.hasOwn(practiceKinds, initial) ? initial : "original_paper",
  );
  return (
    <ExamSection title="Create practice session">
      <form
        className="flex max-w-3xl flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (pending) return;
          const data = new FormData(event.currentTarget);
          onSave({
            analysis_id: id,
            kind,
            paper_id:
              kind === "original_paper"
                ? String(data.get("paper") ?? "") || undefined
                : undefined,
            topic_ids:
              kind === "topic" ? data.getAll("topics").map(String) : undefined,
            family_id:
              kind === "family"
                ? String(data.get("family") ?? "") || undefined
                : undefined,
            limit:
              kind === "original_paper" ? undefined : Number(data.get("limit")),
            duration_minutes: data.get("duration")
              ? Number(data.get("duration"))
              : undefined,
          });
        }}
      >
        <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
          <div className={gridFields}>
            <Pick
              label="Practice mode"
              value={kind}
              onChange={(event) => setKind(event.target.value as Kind)}
            >
              {Object.entries(practiceKinds).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </Pick>
            {kind !== "original_paper" && (
              <TextField
                label="Question limit"
                type="number"
                min={1}
                max={30}
                name="limit"
                defaultValue={8}
                required
              />
            )}
            <TextField
              label="Duration (minutes, optional)"
              type="number"
              min={5}
              max={360}
              name="duration"
              placeholder={
                kind === "original_paper" ? "Use paper duration" : "Untimed"
              }
            />
          </div>
          {kind === "original_paper" && (
            <Pick label="Past paper" name="paper" required defaultValue="">
              <option value="" disabled>
                Choose a paper
              </option>
              {analysis.papers.map((paper) => (
                <option key={paper.id} value={paper.id}>
                  {[
                    paper.year ?? "Undated",
                    paper.session,
                    paper.total_marks === null
                      ? null
                      : `${paper.total_marks} marks`,
                    paper.duration_minutes === null
                      ? null
                      : `${paper.duration_minutes} min`,
                    paper.duplicate_of
                      ? "Duplicate"
                      : paper.complete
                        ? null
                        : "Incomplete",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </option>
              ))}
            </Pick>
          )}
          {kind === "topic" && (
            <Pick
              label="Practice topics (select multiple)"
              name="topics"
              multiple
              required
              size={Math.min(6, Math.max(2, analysis.topics.length))}
              defaultValue={params.get("topic") ? [params.get("topic")!] : []}
            >
              {analysis.topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.title}
                </option>
              ))}
            </Pick>
          )}
          {kind === "family" && (
            <Pick
              label="Question family"
              name="family"
              required
              defaultValue={params.get("family") ?? ""}
            >
              <option value="" disabled>
                Choose a family
              </option>
              {analysis.families.map((family) => (
                <option value={family.id} key={family.id}>
                  {family.title} · {family.appearances} papers
                </option>
              ))}
            </Pick>
          )}
        </fieldset>
        <Message>
          {analysis.questions.length} extracted historical questions in this
          analysis. Practice uses the eligible questions for the selected mode.
        </Message>
        {error && <Message error>{error}</Message>}
        <Button
          size="sm"
          className="self-start"
          disabled={pending || !analysis.questions.length}
        >
          {pending ? "Creating practice…" : "Create practice set"}
        </Button>
      </form>
    </ExamSection>
  );
}

function SavedExam({ course, id }: { course: string; id: string }) {
  const exam = useQuery({
    queryKey: examKey(course, id),
    queryFn: () => getExam(course, id),
    staleTime: Infinity,
  });
  const navigate = useNavigate();
  const client = useQueryClient();
  const start = useMutation({
    mutationFn: () => startSession(course, id),
    onSuccess: (session) => {
      client.setQueryData(sessionQuery(course, session.id).queryKey, session);
      void client.invalidateQueries({
        queryKey: sessionsQuery(course).queryKey,
      });
    },
  });
  return (
    <>
      <ExamHeader
        title={exam.data?.title ?? "Exam Practice"}
        meta={exam.data && origins[exam.data.mode]}
      >
        <ActionLink to={examPath(course, "practice", { view: "history" })}>
          Attempt history
        </ActionLink>
      </ExamHeader>
      {exam.isPending && <ExamLoading label="Loading saved examination" />}
      {exam.isError && (
        <RequestError
          message={exam.error.message}
          retry={() => void exam.refetch()}
        />
      )}
      {exam.data && (
        <ExamSection
          title={exam.data.is_mock ? "Examination preview" : "Practice preview"}
        >
          <p className="text-sm">{exam.data.disclaimer}</p>
          {exam.data.limitation_reason && (
            <Message>{exam.data.limitation_reason}</Message>
          )}
          <Message>
            {exam.data.contains_ai_questions
              ? "Includes AI-generated questions"
              : "Historical questions"}{" "}
            ·{" "}
            {exam.data.duration_minutes === null
              ? "Untimed"
              : `${exam.data.duration_minutes} minutes`}{" "}
            ·{" "}
            {exam.data.total_marks === null
              ? "Marks unspecified"
              : `${exam.data.total_marks} marks`}
          </Message>
          <ul className="divide-y rounded-md border">
            {exam.data.sections.map((section) => (
              <li className="px-3 py-2 text-sm" key={section.id}>
                <span className="font-medium">{section.title}</span> ·{" "}
                {section.selection_mode === "all"
                  ? `Answer all ${section.questions.length}`
                  : `Choose ${section.required_count} of ${section.questions.length}`}
                {section.compulsory_labels.length > 0 &&
                  ` · Compulsory: ${section.compulsory_labels.join(", ")}`}
              </li>
            ))}
          </ul>
          <details>
            <summary className={disclosureClass}>
              Validation ·{" "}
              {exam.data.validation.valid ? "Passed" : "Issues found"}
            </summary>
            <ul className="list-disc pl-5 text-sm">
              {[
                ...exam.data.validation.errors,
                ...exam.data.validation.warnings,
                ...exam.data.validation.checks.map(
                  (check) =>
                    `${check.passed ? "Passed" : "Issue"} · ${check.detail}`,
                ),
              ].map((row, i) => (
                <li key={i}>{row}</li>
              ))}
            </ul>
            {exam.data.validation.semantic_advisory && (
              <Message>{exam.data.validation.semantic_advisory}</Message>
            )}
          </details>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={start.isPending}
              onClick={() => {
                if (!start.isPending)
                  start.mutate(undefined, {
                    onSuccess: (session) => {
                      void navigate(
                        examPath(course, "practice", {
                          analysis: session.analysis_id,
                          session: session.id,
                        }),
                      );
                    },
                  });
              }}
            >
              {start.isPending
                ? "Starting session…"
                : exam.data.is_mock || exam.data.mode === "original_paper"
                  ? "Start examination session"
                  : "Start practice session"}
            </Button>
            <ActionLink
              to={examPath(course, "practice", {
                analysis: exam.data.analysis_id,
                view:
                  exam.data.is_mock || exam.data.mode === "practice_fallback"
                    ? "mocks"
                    : "practice",
              })}
            >
              Back to configuration
            </ActionLink>
          </div>
          {start.isError && <Message error>{start.error.message}</Message>}
        </ExamSection>
      )}
    </>
  );
}

function History({ course }: { course: string }) {
  const sessions = useQuery(sessionsQuery(course));
  const exams = useQuery({
    queryKey: examsKey(course),
    queryFn: () => listExams(course),
  });
  return (
    <div className="flex flex-col gap-4">
      <ExamSection title="Attempt history">
        {sessions.isPending && <ExamLoading label="Loading attempts" />}
        {sessions.isError && (
          <RequestError
            message={sessions.error.message}
            retry={() => void sessions.refetch()}
          />
        )}
        {sessions.data?.length === 0 && (
          <Message>
            Start a practice or examination session to create an attempt.
          </Message>
        )}
        <ul className="divide-y rounded-md border empty:hidden">
          {sessions.data?.map((session) => (
            <li key={session.id}>
              <Link
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-muted"
                to={examPath(course, "practice", {
                  analysis: session.analysis_id,
                  session: session.id,
                })}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <strong className="font-medium wrap-anywhere">
                    {session.title}
                  </strong>
                  <span className="text-xs text-muted-foreground">
                    {origins[session.mode]} · {dateLabel(session.started_at)} ·{" "}
                    {session.attempted_count}/{session.total_questions}{" "}
                    attempted
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {session.has_review ? "Reviewed" : humanize(session.status)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </ExamSection>
      <ExamSection title="Saved examinations and practice sets">
        {exams.isPending && <ExamLoading label="Loading saved examinations" />}
        {exams.isError && (
          <RequestError
            message={exams.error.message}
            retry={() => void exams.refetch()}
          />
        )}
        {exams.data?.length === 0 && (
          <Message>
            No examination or practice sets have been generated.
          </Message>
        )}
        <ul className="divide-y rounded-md border empty:hidden">
          {exams.data?.map((exam) => (
            <li key={exam.id}>
              <Link
                className="flex flex-wrap justify-between gap-2 px-3 py-2 text-sm hover:bg-muted"
                to={examPath(course, "practice", {
                  analysis: exam.analysis_id,
                  exam: exam.id,
                })}
              >
                <span className="min-w-0 font-medium wrap-anywhere">
                  {exam.title}
                </span>
                <span className="text-xs text-muted-foreground">
                  {origins[exam.mode]} · {exam.question_count} questions
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </ExamSection>
    </div>
  );
}
