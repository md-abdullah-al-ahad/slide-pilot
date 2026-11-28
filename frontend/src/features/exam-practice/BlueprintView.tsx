import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { questionKinds, type QuestionKind, type Topic } from "@/api/exams";
import {
  adjustBlueprint,
  type BlueprintSection,
  type BlueprintSlot,
  type ExamBlueprint,
} from "@/api/simulation";
import { Button } from "@/components/ui/button";
import {
  CheckField,
  ExamSection,
  Message,
  Pick,
  TextField,
  disclosureClass,
  gridFields,
} from "@/features/final-exam/ExamUi";
import { humanize } from "@/features/final-exam/paths";
import { SourceEvidence } from "@/features/final-exam/SourceEvidence";

const sourceKind = {
  official: "Official",
  historically_inferred: "Historically inferred",
  adjusted: "Student-adjusted",
  insufficient: "Insufficient evidence",
};
type Adjustment = Parameters<typeof adjustBlueprint>[1];

export function BlueprintView({
  course,
  blueprint,
  topics,
}: {
  course: string;
  blueprint: ExamBlueprint;
  topics: Topic[];
}) {
  const [editing, setEditing] = useState(false);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (input: Adjustment) => adjustBlueprint(course, input),
    onSuccess: (next) => {
      client.setQueryData(
        ["simulations", course, "blueprint", next.analysis_id],
        next,
      );
      setEditing(false);
    },
  });
  const topicNames = new Map(topics.map((topic) => [topic.id, topic.title]));
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">Examination blueprint</h2>
          <Message>
            {sourceKind[blueprint.source_kind]}
            {blueprint.source_kind === "adjusted"
              ? ` · Based on ${sourceKind[blueprint.origin_kind].toLowerCase()} evidence`
              : ""}
            {blueprint.confirmed ? " · Confirmed" : ""}
          </Message>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setEditing(!editing);
            save.reset();
          }}
        >
          {editing ? "Cancel adjustment" : "Adjust blueprint"}
        </Button>
      </div>
      <p className="text-sm font-medium">{blueprint.title}</p>
      <Message>
        {blueprint.duration_minutes === null
          ? "Duration unspecified"
          : `${blueprint.duration_minutes} min`}{" "}
        ·{" "}
        {blueprint.total_marks === null
          ? "Total marks unspecified"
          : `${blueprint.total_marks} required marks`}{" "}
        · {blueprint.sections.length} sections
      </Message>
      <ul className="list-disc pl-5 text-sm text-muted-foreground empty:hidden">
        {blueprint.notices.map((notice, i) => (
          <li key={i}>{notice}</li>
        ))}
      </ul>
      <SourceEvidence
        course={course}
        sources={blueprint.evidence_sources}
        label="Blueprint evidence"
      />
      {editing ? (
        <BlueprintEditor
          key={blueprint.id}
          blueprint={blueprint}
          topics={topics}
          pending={save.isPending}
          error={save.error?.message}
          onSave={(input) => save.mutate(input)}
        />
      ) : (
        <ul className="divide-y rounded-md border empty:hidden">
          {blueprint.sections.map((section) => (
            <li key={section.id} className="px-3">
              <details>
                <summary className={disclosureClass}>
                  <span className="flex-1">{section.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {selection(section)}
                  </span>
                </summary>
                <div className="flex flex-col gap-2 pb-3">
                  <Message>
                    {section.total_offered_marks ?? "—"} offered ·{" "}
                    {section.total_required_marks ?? "—"} required marks
                    {section.compulsory_labels.length > 0 &&
                      ` · Compulsory: ${section.compulsory_labels.join(", ")}`}
                  </Message>
                  <ul className="divide-y border-y">
                    {section.slots.map((slot) => (
                      <li key={slot.label} className="py-2 text-sm">
                        <p>
                          <strong>Question {slot.label}</strong> ·{" "}
                          {slot.marks ?? "—"} marks ·{" "}
                          {slot.compulsory ? "Compulsory" : "Optional"}
                          {slot.preferred_kind &&
                            ` · ${questionKinds[slot.preferred_kind]}`}
                        </p>
                        {slot.preferred_topic_ids.length > 0 && (
                          <Message>
                            {slot.preferred_topic_ids
                              .map((id) => topicNames.get(id))
                              .join(", ")}
                          </Message>
                        )}
                        {slot.subparts.length > 0 && (
                          <Message>
                            {slot.subparts
                              .map(
                                (part) =>
                                  `${part.label} (${part.marks ?? "—"} marks)`,
                              )
                              .join(" · ")}
                          </Message>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {(Object.keys(blueprint.topic_marks_distribution).length > 0 ||
        Object.keys(blueprint.question_type_distribution).length > 0) && (
        <ExamSection title="Blueprint distribution">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium">Topic marks</h3>
              <ul className="divide-y">
                {Object.entries(blueprint.topic_marks_distribution).map(
                  ([id, value]) => (
                    <li key={id} className="flex justify-between py-1 text-sm">
                      <span>{topicNames.get(id) ?? id}</span>
                      <span>{value}</span>
                    </li>
                  ),
                )}
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-medium">Question types</h3>
              <ul className="divide-y">
                {Object.entries(blueprint.question_type_distribution).map(
                  ([key, value]) => (
                    <li key={key} className="flex justify-between py-1 text-sm">
                      <span>{humanize(key)}</span>
                      <span>{value}</span>
                    </li>
                  ),
                )}
              </ul>
            </div>
          </div>
        </ExamSection>
      )}
    </div>
  );
}

function selection(section: BlueprintSection) {
  return section.selection_mode === "all"
    ? `Answer all ${section.question_count}`
    : `Choose ${section.required_count} of ${section.question_count}`;
}

const newSlot = (label: string): BlueprintSlot => ({
  label,
  marks: null,
  compulsory: false,
  subparts: [],
  preferred_kind: null,
  preferred_topic_ids: [],
});
const newSection = (): BlueprintSection => ({
  id: crypto.randomUUID(),
  title: "",
  selection_mode: "all",
  question_count: 1,
  required_count: 1,
  compulsory_labels: [],
  marks_per_question: null,
  total_offered_marks: null,
  total_required_marks: null,
  slots: [newSlot("1")],
});
const KindOptions = () => (
  <>
    <option value="">Any type</option>
    {Object.entries(questionKinds).map(([key, value]) => (
      <option key={key} value={key}>
        {value}
      </option>
    ))}
  </>
);

function BlueprintEditor({
  blueprint,
  topics,
  pending,
  error,
  onSave,
}: {
  blueprint: ExamBlueprint;
  topics: Topic[];
  pending: boolean;
  error?: string;
  onSave: (data: Adjustment) => void;
}) {
  const [sections, setSections] = useState(() =>
    blueprint.sections.length
      ? blueprint.sections.map((section) => ({
          ...section,
          slots: section.slots.length
            ? section.slots
            : Array.from({ length: section.question_count }, (_, index) =>
                newSlot(String(index + 1)),
              ),
        }))
      : [newSection()],
  );
  function sectionUpdate(index: number, update: Partial<BlueprintSection>) {
    setSections((previous) =>
      previous.map((section, i) =>
        i === index ? { ...section, ...update } : section,
      ),
    );
  }
  return (
    <form
      className="flex max-w-4xl flex-col gap-3 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const form = new FormData(event.currentTarget);
        function distribution(keys: string[], prefix: string) {
          return Object.fromEntries(
            keys.flatMap((key) => {
              const raw = String(form.get(prefix + key) ?? "");
              return raw === "" ? [] : [[key, Number(raw)]];
            }),
          );
        }
        onSave({
          analysis_id: blueprint.analysis_id,
          title: String(form.get("title")).trim() || undefined,
          duration_minutes: Number(form.get("duration")),
          total_marks: Number(form.get("marks")),
          sections: sections.map((section) => ({
            ...section,
            title: section.title.trim(),
            question_count: section.slots.length,
            required_count:
              section.selection_mode === "all"
                ? section.slots.length
                : section.required_count,
            compulsory_labels: section.slots
              .filter((slot) => slot.compulsory)
              .map((slot) => slot.label),
            total_offered_marks: null,
            total_required_marks: null,
          })),
          topic_marks_distribution: distribution(
            topics.map((topic) => topic.id),
            "topic-",
          ),
          question_type_distribution: distribution(
            Object.keys(questionKinds),
            "kind-",
          ),
        });
      }}
    >
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
        <div className={gridFields}>
          <TextField
            label="Blueprint title"
            name="title"
            defaultValue={blueprint.title}
            maxLength={180}
          />
          <TextField
            label="Duration (minutes)"
            name="duration"
            type="number"
            min={10}
            max={1440}
            defaultValue={blueprint.duration_minutes ?? ""}
            required
          />
          <TextField
            label="Total required marks"
            name="marks"
            type="number"
            min={0.01}
            max={10000}
            step="any"
            defaultValue={blueprint.total_marks ?? ""}
            required
          />
        </div>
        {sections.map((section, index) => (
          <fieldset
            key={section.id}
            className="flex min-w-0 flex-col gap-2 rounded-md border p-3"
          >
            <legend className="px-1 text-sm font-medium">
              Section {index + 1}
            </legend>
            <div className={gridFields}>
              <TextField
                label="Section title"
                value={section.title}
                onChange={(event) =>
                  sectionUpdate(index, { title: event.target.value })
                }
                required
                maxLength={180}
              />
              <Pick
                label="Question selection"
                value={section.selection_mode}
                onChange={(event) =>
                  sectionUpdate(index, {
                    selection_mode: event.target
                      .value as BlueprintSection["selection_mode"],
                  })
                }
              >
                <option value="all">Answer all</option>
                <option value="choose">Choose questions</option>
              </Pick>
              {section.selection_mode === "choose" && (
                <TextField
                  label="Required questions"
                  type="number"
                  min={1}
                  max={section.slots.length}
                  value={section.required_count}
                  onChange={(event) =>
                    sectionUpdate(index, {
                      required_count: Number(event.target.value),
                    })
                  }
                  required
                />
              )}
              <TextField
                label="Default marks per question"
                type="number"
                min={0.01}
                max={10000}
                step="any"
                value={section.marks_per_question ?? ""}
                onChange={(event) =>
                  sectionUpdate(index, {
                    marks_per_question: event.target.value
                      ? Number(event.target.value)
                      : null,
                  })
                }
              />
            </div>
            <ul className="divide-y border-y">
              {section.slots.map((slot, slotIndex) => (
                <li key={slotIndex}>
                  <SlotEditor
                    slot={slot}
                    index={slotIndex}
                    all={section.selection_mode === "all"}
                    topics={topics}
                    onChange={(next) =>
                      sectionUpdate(index, {
                        slots: section.slots.map((item, i) =>
                          i === slotIndex ? next : item,
                        ),
                      })
                    }
                    remove={
                      section.slots.length > 1
                        ? () =>
                            sectionUpdate(index, {
                              slots: section.slots.filter(
                                (_, i) => i !== slotIndex,
                              ),
                            })
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={section.slots.length >= 50}
                onClick={() => {
                  let number = section.slots.length + 1;
                  while (
                    section.slots.some((slot) => slot.label === String(number))
                  )
                    number++;
                  sectionUpdate(index, {
                    slots: [...section.slots, newSlot(String(number))],
                  });
                }}
              >
                Add question slot
              </Button>
              {sections.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setSections(sections.filter((_, i) => i !== index))
                  }
                >
                  Remove section
                </Button>
              )}
            </div>
          </fieldset>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={sections.length >= 20}
          onClick={() => setSections([...sections, newSection()])}
        >
          Add section
        </Button>
        <details className="border-y">
          <summary className={disclosureClass}>
            Topic and question-type targets
          </summary>
          <div className={gridFields + " pb-3"}>
            {topics.map((topic) => (
              <TextField
                key={topic.id}
                label={topic.title + " marks"}
                name={"topic-" + topic.id}
                type="number"
                min={0}
                step="any"
                defaultValue={
                  blueprint.topic_marks_distribution[topic.id] ?? ""
                }
              />
            ))}
            {Object.entries(questionKinds).map(([key, value]) => (
              <TextField
                key={key}
                label={value + " questions"}
                name={"kind-" + key}
                type="number"
                min={0}
                defaultValue={blueprint.question_type_distribution[key] ?? ""}
              />
            ))}
          </div>
        </details>
      </fieldset>
      {error && <Message error>{error}</Message>}
      <Button className="self-start" disabled={pending}>
        {pending ? "Saving blueprint…" : "Save blueprint adjustment"}
      </Button>
    </form>
  );
}

function SlotEditor({
  slot,
  index,
  all,
  topics,
  onChange,
  remove,
}: {
  slot: BlueprintSlot;
  index: number;
  all: boolean;
  topics: Topic[];
  onChange: (slot: BlueprintSlot) => void;
  remove?: () => void;
}) {
  return (
    <details>
      <summary className={disclosureClass}>
        Question {slot.label || index + 1}
        {slot.marks !== null ? ` · ${slot.marks} marks` : ""}
      </summary>
      <div className="flex min-w-0 flex-col gap-2 pb-3">
        <div className={gridFields}>
          <TextField
            label="Question label"
            value={slot.label}
            onChange={(event) =>
              onChange({ ...slot, label: event.target.value })
            }
            required
          />
          <TextField
            label="Slot marks"
            type="number"
            min={0.01}
            max={10000}
            step="any"
            value={slot.marks ?? ""}
            onChange={(event) =>
              onChange({
                ...slot,
                marks: event.target.value ? Number(event.target.value) : null,
              })
            }
          />
          <Pick
            label="Preferred question type"
            value={slot.preferred_kind ?? ""}
            onChange={(event) =>
              onChange({
                ...slot,
                preferred_kind: (event.target.value as QuestionKind) || null,
              })
            }
          >
            <KindOptions />
          </Pick>
        </div>
        <CheckField
          checked={all || slot.compulsory}
          disabled={all}
          onChange={(event) =>
            onChange({ ...slot, compulsory: event.target.checked })
          }
        >
          Compulsory
        </CheckField>
        <Pick
          label="Preferred topics (select multiple)"
          multiple
          size={Math.min(4, Math.max(2, topics.length))}
          value={slot.preferred_topic_ids}
          onChange={(event) =>
            onChange({
              ...slot,
              preferred_topic_ids: Array.from(
                event.target.selectedOptions,
                (item) => item.value,
              ),
            })
          }
        >
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.title}
            </option>
          ))}
        </Pick>
        {slot.subparts.map((part, i) => (
          <div key={i} className={gridFields + " items-end border-t pt-2"}>
            <TextField
              label="Subpart label"
              value={part.label}
              required
              onChange={(event) =>
                onChange({
                  ...slot,
                  subparts: slot.subparts.map((item, j) =>
                    j === i ? { ...item, label: event.target.value } : item,
                  ),
                })
              }
            />
            <TextField
              label="Subpart marks"
              type="number"
              min={0}
              step="any"
              value={part.marks ?? ""}
              onChange={(event) =>
                onChange({
                  ...slot,
                  subparts: slot.subparts.map((item, j) =>
                    j === i
                      ? {
                          ...item,
                          marks: event.target.value
                            ? Number(event.target.value)
                            : null,
                        }
                      : item,
                  ),
                })
              }
            />
            <Pick
              label="Subpart type"
              value={part.preferred_kind ?? ""}
              onChange={(event) =>
                onChange({
                  ...slot,
                  subparts: slot.subparts.map((item, j) =>
                    j === i
                      ? {
                          ...item,
                          preferred_kind:
                            (event.target.value as QuestionKind) || null,
                        }
                      : item,
                  ),
                })
              }
            >
              <KindOptions />
            </Pick>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                onChange({
                  ...slot,
                  subparts: slot.subparts.filter((_, j) => j !== i),
                })
              }
            >
              Remove subpart
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onChange({
                ...slot,
                subparts: [
                  ...slot.subparts,
                  {
                    label: String.fromCharCode(97 + slot.subparts.length),
                    marks: null,
                    preferred_kind: null,
                  },
                ],
              })
            }
          >
            Add subpart
          </Button>
          {remove && (
            <Button type="button" size="sm" variant="ghost" onClick={remove}>
              Remove slot
            </Button>
          )}
        </div>
      </div>
    </details>
  );
}
