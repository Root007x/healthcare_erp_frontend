"use client";

import type { ConsultationContent, ConsultationVersion } from "@/api/types";
import { Button, DateTimeText, Notice, Person } from "@/components/ui";
import { diagnosisKindLabel } from "@/lib/labels";
import { formatDay } from "@/lib/time";
import { CONTENT_FIELDS, FIELD_LABEL, sameField, toContent, type ContentField } from "./consultationForm";
import Box from "@mui/material/Box";
import { alpha } from "@mui/material/styles";

export interface Conflict {
  theirs: ConsultationVersion;
  /** What the user started from; null when they were opening a new one. */
  previous: ConsultationContent | null;
  message: string;
}

function FieldValue({ field, content }: { field: ContentField; content: ConsultationContent }) {
  if (field === "diagnoses") {
    if (content.diagnoses.length === 0)
      return (
        <Box component="span" sx={{ color: "text.muted" }}>
          None
        </Box>
      );
    return (
      <Box component="ul" sx={{ "& > :not(:last-child)": { mb: 0.25 } }}>
        {content.diagnoses.map((d, i) => (
          <li key={i}>
            {diagnosisKindLabel[d.kind]}: {d.description}
            {d.icd10_code && (
              <Box component="span" sx={{ typography: "mono", color: "text.secondary" }}>
                {" "}
                {d.icd10_code}
              </Box>
            )}
          </li>
        ))}
      </Box>
    );
  }
  const v = content[field];
  if (v === null || v === "")
    return (
      <Box component="span" sx={{ color: "text.muted" }}>
        Empty
      </Box>
    );
  if (field === "follow_up_date")
    return (
      <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
        {formatDay(v as string, "long")}
      </Box>
    );
  return (
    <Box component="span" sx={{ whiteSpace: "pre-wrap", overflowWrap: "break-word" }}>
      {v as string}
    </Box>
  );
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
      <Notice
        tone="calm"
        action={
          <Button size="sm" variant="ghost" onClick={onHide}>
            Dismiss
          </Button>
        }
      >
        Your edits now match version {v}. Nothing else to compare.
      </Notice>
    );
  }
  return (
    <Box
      component="section"
      aria-labelledby="conflict-title"
      sx={{
        borderRadius: "4px",
        border: 1,
        borderColor: (t) => alpha(t.palette.warning.main, 0.4),
        bgcolor: "warning.container",
        px: 2,
        py: 1.5,
      }}
      role="region"
    >
      <Box component="h3" id="conflict-title" sx={{ fontWeight: 500, color: "text.primary" }}>
        {conflict.message}
      </Box>
      <Box component="p" sx={{ mt: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
        Your edits haven&rsquo;t been saved and are still in the form.
        {conflict.previous && " Fields you hadn't touched now show version " + v + "."} Compare the rest below, keep
        yours or use theirs, then save: your save will be based on version {v}, recorded by{" "}
        <Person person={conflict.theirs.recorded_by} /> at <DateTimeText iso={conflict.theirs.recorded_at} />.
      </Box>
      <Box sx={{ mt: 1.5, "& > :not(:last-child)": { mb: 1.5 } }}>
        {diffs.map((f) => {
          const bothChanged = conflict.previous ? !sameField(conflict.previous, theirs, f) : true;
          return (
            <Box
              key={f}
              sx={{ borderRadius: "4px", border: 1, borderColor: "divider", bgcolor: "background.paper", p: 1.5 }}
            >
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1,
                }}
              >
                <Box component="h4" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500 }}>
                  {FIELD_LABEL[f]}
                  {bothChanged && conflict.previous && (
                    <Box component="span" sx={{ ml: 1, fontWeight: 400, color: "warning.main" }}>
                      changed in both
                    </Box>
                  )}
                </Box>
                <Button size="sm" onClick={() => onUseTheirs(f)}>
                  Use version {v}
                </Button>
              </Box>
              <Box
                sx={{
                  mt: 1,
                  display: "grid",
                  gap: 1.5,
                  fontSize: "0.875rem",
                  lineHeight: "1.3rem",
                  gridTemplateColumns: { sm: "repeat(2, minmax(0, 1fr))" },
                }}
              >
                <Box sx={{ minWidth: "0px" }}>
                  <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                    Version {v}
                  </Box>
                  <Box sx={{ mt: 0.25 }}>
                    <FieldValue field={f} content={theirs} />
                  </Box>
                </Box>
                <Box sx={{ minWidth: "0px", borderLeft: { sm: 1 }, borderColor: { sm: "divider" }, pl: { sm: 1.5 } }}>
                  <Box component="p" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                    Your edits
                  </Box>
                  <Box sx={{ mt: 0.25 }}>
                    <FieldValue field={f} content={draft} />
                  </Box>
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>
      <Box sx={{ mt: 1.5, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 1 }}>
        <Button size="sm" variant="ghost" onClick={onHide}>
          Hide comparison
        </Button>
        <Button size="sm" variant="quiet-danger" onClick={onDiscardMine}>
          Discard my edits and use version {v}
        </Button>
      </Box>
    </Box>
  );
}
