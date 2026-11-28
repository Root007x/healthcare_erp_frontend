"use client";

import type { ConsultationContent, ConsultationVersion } from "@/api/types";
import { Button, DateTimeText, Notice, Person } from "@/components/ui";
import { diagnosisKindLabel } from "@/lib/labels";
import { formatDay } from "@/lib/time";
import { CONTENT_FIELDS, FIELD_LABEL, sameField, toContent, type ContentField } from "./consultationForm";

export interface Conflict {
  theirs: ConsultationVersion;
  /** What the user started from; null when they were opening a new one. */
  previous: ConsultationContent | null;
  message: string;
}

function FieldValue({ field, content }: { field: ContentField; content: ConsultationContent }) {
  if (field === "diagnoses") {
    if (content.diagnoses.length === 0) return <span className="text-ink-3">None</span>;
    return (
      <ul className="space-y-0.5">
        {content.diagnoses.map((d, i) => (
          <li key={i}>
            {diagnosisKindLabel[d.kind]}: {d.description}
            {d.icd10_code && <span className="ident text-ink-2"> {d.icd10_code}</span>}
          </li>
        ))}
      </ul>
    );
  }
  const v = content[field];
  if (v === null || v === "") return <span className="text-ink-3">Empty</span>;
  if (field === "follow_up_date") return <span className="tabular">{formatDay(v as string, "long")}</span>;
  return <span className="whitespace-pre-wrap break-words">{v as string}</span>;
}

/** A newer version arrived while editing: compare field by field, keep yours or use theirs. */
export function ConflictPanel({
  conflict,
  draft,
  onUseTheirs,
  onDiscardMine,
  onHide,
}: {
  conflict: Conflict;
  draft: ConsultationContent;
  onUseTheirs: (f: ContentField) => void;
  onDiscardMine: () => void;
  onHide: () => void;
}) {
  const theirs = toContent(conflict.theirs);
  const diffs = CONTENT_FIELDS.filter((f) => !sameField(draft, theirs, f));
  const v = conflict.theirs.version;
  if (diffs.length === 0) {
    return (
      <Notice tone="calm" action={<Button size="sm" variant="ghost" onClick={onHide}>Dismiss</Button>}>
        Your edits now match version {v}. Nothing else to compare.
      </Notice>
    );
  }
  return (
    <section
      aria-labelledby="conflict-title"
      className="rounded-md border border-caution/40 bg-caution-soft px-4 py-3"
      role="region"
    >
      <h3 id="conflict-title" className="font-semibold text-ink">
        {conflict.message}
      </h3>
      <p className="mt-1 text-sm text-ink-2">
        Your edits haven&rsquo;t been saved and are still in the form.
        {conflict.previous && " Fields you hadn't touched now show version " + v + "."} Compare the rest below, keep
        yours or use theirs, then save: your save will be based on version {v}, recorded by{" "}
        <Person person={conflict.theirs.recorded_by} /> at <DateTimeText iso={conflict.theirs.recorded_at} />.
      </p>
      <div className="mt-3 space-y-3">
        {diffs.map((f) => {
          const bothChanged = conflict.previous ? !sameField(conflict.previous, theirs, f) : true;
          return (
            <div key={f} className="rounded-md border border-rule bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">
                  {FIELD_LABEL[f]}
                  {bothChanged && conflict.previous && (
                    <span className="ml-2 font-normal text-caution">changed in both</span>
                  )}
                </h4>
                <Button size="sm" onClick={() => onUseTheirs(f)}>
                  Use version {v}
                </Button>
              </div>
              <div className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="text-xs text-ink-3">Version {v}</p>
                  <div className="mt-0.5">
                    <FieldValue field={f} content={theirs} />
                  </div>
                </div>
                <div className="min-w-0 sm:border-l sm:border-rule sm:pl-3">
                  <p className="text-xs text-ink-3">Your edits</p>
                  <div className="mt-0.5">
                    <FieldValue field={f} content={draft} />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onHide}>
          Hide comparison
        </Button>
        <Button size="sm" variant="quiet-danger" onClick={onDiscardMine}>
          Discard my edits and use version {v}
        </Button>
      </div>
    </section>
  );
}
