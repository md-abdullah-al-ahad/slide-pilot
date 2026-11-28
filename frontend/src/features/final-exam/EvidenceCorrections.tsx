import { useState, type FormEvent } from "react";
import {
  type AnalysisResult,
  type Concept,
  type Question,
  type Relevance,
  type Source,
  type Topic,
} from "@/api/exams";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MathText } from "@/components/shared/MathText";
import {
  disclosureClass,
  Field,
  gridFields,
  Message,
  Pick,
  TextArea,
  TextField,
} from "./ExamUi";
import type { useCorrection } from "./useCorrection";
import { EvidenceDocument, SourceEvidence } from "./SourceEvidence";

type Correction = ReturnType<typeof useCorrection>;

export function QuestionCorrection({
  course,
  question,
  topics,
  edit,
}: {
  course: string;
  question: Question;
  topics: Topic[];
  edit: Correction;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const marks = String(data.get("marks") ?? "");
    edit.mutate({
      questions: {
        [question.id]: {
          marks: marks === "" ? null : Number(marks),
          relevance: data.get("relevance") as Relevance,
          topic_ids: data.getAll("topics").map(String),
        },
      },
    });
  }
  return (
    <details className="border-t pt-1">
      <summary className={disclosureClass}>
        Correct marks or topic mapping
      </summary>
      <form onSubmit={submit} className="flex flex-col items-start gap-3 pb-2">
        <div className={gridFields}>
          <TextField
            label="Marks"
            name="marks"
            type="number"
            min={0}
            max={10000}
            step="any"
            defaultValue={question.marks ?? ""}
          />
          <Pick
            label="Syllabus relevance"
            name="relevance"
            defaultValue={question.relevance}
          >
            <option value="current">Current</option>
            <option value="outside">Outside syllabus</option>
            <option value="uncertain">Uncertain</option>
          </Pick>
        </div>
        <Pick
          label="Mapped topics (select multiple)"
          name="topics"
          multiple
          size={Math.min(6, Math.max(2, topics.length))}
          defaultValue={question.topic_ids}
        >
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.title}
            </option>
          ))}
        </Pick>
        <SourceEvidence course={course} sources={question.sources} />
        <Message>
          Saving publishes a new analysis revision after processing.
        </Message>
        <Button size="sm" disabled={edit.isPending}>
          Save question correction
        </Button>
        {edit.isError && <Message error>{edit.error.message}</Message>}
      </form>
    </details>
  );
}

export function TopicCorrection({
  course,
  topic,
  topics,
  edit,
}: {
  course: string;
  topic: Topic;
  topics: Topic[];
  edit: Correction;
}) {
  const excluded = new Set([topic.id]);
  for (let size = 0; size !== excluded.size;) {
    size = excluded.size;
    topics.forEach((item) => {
      if (item.parent_id && excluded.has(item.parent_id)) excluded.add(item.id);
    });
  }
  return (
    <details>
      <summary className={disclosureClass}>Correct topic</summary>
      <form
        className="flex flex-col items-start gap-3 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          edit.mutate({
            topics: {
              [topic.id]: {
                title: String(data.get("title")).trim(),
                parent_id: String(data.get("parent") ?? "") || null,
                concept: data.get("concept") as Concept,
                emphasis: data.get("emphasis") as Topic["emphasis"],
              },
            },
          });
        }}
      >
        <div className={gridFields}>
          <TextField
            label="Topic title"
            name="title"
            defaultValue={topic.title}
            maxLength={180}
            required
          />
          <Pick
            label="Parent topic"
            name="parent"
            defaultValue={topic.parent_id ?? ""}
          >
            <option value="">Top level</option>
            {topics
              .filter((item) => !excluded.has(item.id))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
          </Pick>
          <Pick
            label="Concept type"
            name="concept"
            defaultValue={topic.concept}
          >
            <option value="unspecified">Unspecified</option>
            <option value="theoretical">Theoretical</option>
            <option value="mathematical">Mathematical</option>
            <option value="practical">Practical</option>
          </Pick>
          <Pick
            label="Syllabus emphasis"
            name="emphasis"
            defaultValue={topic.emphasis}
          >
            <option value="standard">Standard</option>
            <option value="core">Core</option>
          </Pick>
        </div>
        <SourceEvidence course={course} sources={[topic.source]} />
        <Message>Saving creates a new analysis revision.</Message>
        <Button size="sm" disabled={edit.isPending}>
          Save topic correction
        </Button>
        {edit.isError && <Message error>{edit.error.message}</Message>}
      </form>
    </details>
  );
}

export function EvidenceReview({
  course,
  analysis,
  edit,
}: {
  course: string;
  analysis: AnalysisResult;
  edit: Correction;
}) {
  const [page, setPage] = useState<Source>();
  const uncertain = analysis.page_evidence.filter(
    (item) => item.uncertain || item.method === "unreadable",
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="font-semibold">Review evidence</h2>
      {!analysis.notices.length && (
        <Message>No evidence issues were flagged.</Message>
      )}
      <ul className="divide-y rounded-md border empty:hidden">
        {analysis.notices.map((notice, index) => {
          const question = analysis.questions.find(
            (item) => item.id === notice.target,
          );
          const unresolvedMarks =
            notice.code === "marks_unresolved"
              ? analysis.questions.filter(
                  (item) =>
                    item.paper_id === notice.target && item.marks === null,
                )
              : [];
          const target = notice.sources.find((source) =>
            analysis.page_evidence.some(
              (item) =>
                item.document_id === source.document_id &&
                item.page === source.page,
            ),
          );
          return (
            <li
              key={notice.code + index}
              className="flex min-w-0 flex-col gap-2 px-3 py-3"
            >
              <p className="text-sm wrap-anywhere">{notice.message}</p>
              {question && (
                <p className="text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                  <MathText text={question.text} />
                </p>
              )}
              <SourceEvidence course={course} sources={notice.sources} />
              {target && (
                <Button
                  size="sm"
                  variant="outline"
                  className="self-start"
                  onClick={() => {
                    edit.reset();
                    setPage(target);
                  }}
                >
                  Correct page transcription
                </Button>
              )}
              {question && (
                <QuestionCorrection
                  course={course}
                  question={question}
                  topics={analysis.topics}
                  edit={edit}
                />
              )}
              {unresolvedMarks.length > 0 && (
                <details className="border-t">
                  <summary className={disclosureClass}>
                    Review questions with unresolved marks ·{" "}
                    {unresolvedMarks.length}
                  </summary>
                  <ul className="divide-y">
                    {unresolvedMarks.map((item) => (
                      <li key={item.id} className="flex flex-col gap-1 py-2">
                        <p className="text-sm font-medium">
                          Question {item.label}
                        </p>
                        <div className="text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                          <MathText text={item.text} />
                        </div>
                        <QuestionCorrection
                          course={course}
                          question={item}
                          topics={analysis.topics}
                          edit={edit}
                        />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      <details className="border-t">
        <summary className={disclosureClass}>
          Page processing evidence · {analysis.page_evidence.length} pages
        </summary>
        <Message>
          {uncertain.length} uncertain or unreadable ·{" "}
          {analysis.page_evidence.filter((item) => item.visual).length} with
          visual material
        </Message>
        <ul className="divide-y">
          {uncertain.map((item) => (
            <li
              key={item.document_id + item.page}
              className="flex flex-wrap items-center gap-2 py-2"
            >
              <SourceEvidence
                course={course}
                sources={[
                  { ...item, first_line: null, last_line: null, quote: "" },
                ]}
              />
              <Message>{item.method}</Message>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  edit.reset();
                  setPage({
                    ...item,
                    first_line: null,
                    last_line: null,
                    quote: "",
                  });
                }}
              >
                Correct page {item.page}
              </Button>
            </li>
          ))}
        </ul>
      </details>
      <Dialog
        open={Boolean(page)}
        onOpenChange={(open) => {
          if (!open && !edit.isPending) setPage(undefined);
        }}
      >
        <DialogContent
          className="max-h-[calc(100svh-2rem)] overflow-auto sm:max-w-5xl"
          showCloseButton={!edit.isPending}
        >
          <DialogHeader>
            <DialogTitle>Correct page transcription</DialogTitle>
            <DialogDescription>
              Transcribe the entire page. Saving processes a new revision.
            </DialogDescription>
          </DialogHeader>
          {page && (
            <div className="grid min-w-0 gap-4 md:grid-cols-2">
              <EvidenceDocument course={course} source={page} />
              <form
                className="flex min-w-0 flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = String(
                    new FormData(event.currentTarget).get("transcription") ??
                      "",
                  ).trim();
                  if (text)
                    edit.mutate({
                      pages: [
                        {
                          document_id: page.document_id,
                          page: page.page,
                          text,
                        },
                      ],
                    });
                }}
              >
                <Field label="Full page transcription">
                  <TextArea
                    name="transcription"
                    rows={9}
                    maxLength={150000}
                    required
                  />
                </Field>
                {edit.isError && <Message error>{edit.error.message}</Message>}
                <Button className="self-start" disabled={edit.isPending}>
                  Save page correction
                </Button>
              </form>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
