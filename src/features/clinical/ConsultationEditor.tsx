"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Consultation } from "@/api/types";
import {
  Button,
  ConfirmDialog,
  DateTimeText,
  FormError,
  Notice,
  ReasonDialog,
  StatusMark,
  StickyActionBar,
} from "@/components/ui";
import { preventEnterSubmit } from "@/lib/forms";
import { useUnsavedChangesGuard } from "@/lib/hooks";
import { ConflictPanel } from "./ConsultationConflict";
import { ContentFields } from "./ConsultationFields";
import { FIELD_LABEL, type ContentField } from "./consultationForm";
import { ConsultationStatusMark, DiagnosisList } from "./shared";
import { useConsultationDraft } from "./useConsultationDraft";
import Box from "@mui/material/Box";

/** Optional sections a signature would leave empty, named in the sign confirmation. */
const OPTIONAL_SECTIONS: ContentField[] = ["symptoms", "examination", "assessment_plan", "follow_up_date"];

/**
 * The doctor's editor (guide 3.5). Each save is a full snapshot and a permanent version,
 * so saving is an explicit action (never Enter in a field). Unsaved text lives only in
 * this component's state: never in storage or the URL. Leaving with unsaved text asks
 * first. On a stale-version 409 the draft is kept and compared field by field.
 */
export function ConsultationEditor({
  appointmentId,
  consultation,
  visitDay,
  patientName,
  openBlockedReason,
  barContext,
}: {
  appointmentId: string;
  consultation: Consultation | null;
  visitDay: string | null;
  patientName: string | null;
  openBlockedReason: string | null;
  /** Kept in sight in the save bar while the doctor scrolls (patient and allergies). */
  barContext?: ReactNode;
}) {
  const d = useConsultationDraft({ appointmentId, consultation, visitDay });
  const { form, dx, base, baseContent, dirty, status, consultationId, busy, saveError } = d;
  const [signOpen, setSignOpen] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  useUnsavedChangesGuard(dirty, "Leave this consultation? Your unsaved changes will be lost.");

  // The error sits above the save bar: bring it into view, wherever the doctor is.
  useEffect(() => {
    if (saveError) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [saveError]);

  const dxRootError = form.formState.errors.diagnoses?.root?.message ?? form.formState.errors.diagnoses?.message;
  const signBlocked = dirty
    ? "Save your changes before signing."
    : baseContent.diagnoses.length === 0
      ? "Add at least one diagnosis (a provisional one will do) and save it first."
      : null;
  const notRecorded = OPTIONAL_SECTIONS.filter((f) =>
    f === "follow_up_date" ? !baseContent.follow_up_date && !baseContent.follow_up_instructions : !baseContent[f],
  ).map((f) => (f === "follow_up_date" ? "follow-up" : FIELD_LABEL[f].toLowerCase()));

  return (
    <Box
      component="section"
      aria-labelledby="consultation-editor-title"
      sx={{ borderRadius: "12px", border: 1, borderColor: "divider", bgcolor: "background.paper" }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 1,
          px: { xs: 2, sm: 2.5 },
          pt: 2,
        }}
      >
        <div>
          <Box
            component="h2"
            id="consultation-editor-title"
            sx={{ fontSize: "1.075rem", lineHeight: "1.5rem", fontWeight: 500 }}
          >
            {consultationId ? "Consultation" : "Open the consultation"}
          </Box>
          {!consultationId && (
            <Box component="p" sx={{ mt: 0.25, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
              Only the chief complaint is needed to open it. Everything else can follow.
            </Box>
          )}
        </div>
        {base && (
          <Box
            component="p"
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              fontSize: "0.875rem",
              lineHeight: "1.3rem",
              color: "text.secondary",
            }}
          >
            <ConsultationStatusMark status={base.status} />
            <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
              version {base.version}
            </Box>
          </Box>
        )}
      </Box>

      <Box
        component="form"
        onSubmit={(e) => void form.handleSubmit(d.submitValid)(e)}
        onKeyDown={preventEnterSubmit}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2.5 }, px: { xs: 2, sm: 2.5 }, pb: 0, pt: 2 }}
      >
        {d.conflict && (
          <ConflictPanel
            conflict={d.conflict}
            draft={d.draft}
            onUseTheirs={d.useTheirs}
            onDiscardMine={() => d.conflict && d.adopt(d.conflict.theirs)}
            onHide={d.hideConflict}
          />
        )}
        {d.info && (
          <Notice
            tone="calm"
            action={
              <Button size="sm" variant="ghost" onClick={d.dismissInfo}>
                Dismiss
              </Button>
            }
          >
            {d.info}
          </Notice>
        )}
        {status === "signed" && (
          <Notice tone="calm">
            This consultation is signed. Changes are saved as amendments, each with a reason, and it stays signed.
          </Notice>
        )}

        <ContentFields form={form} dx={dx} visitDay={visitDay} dxRootError={dxRootError} />

        {(!!saveError || (!consultationId && openBlockedReason)) && (
          <Box ref={errorRef} sx={{ "& > :not(:last-child)": { mb: 1 } }}>
            <FormError error={saveError} />
            {!consultationId && openBlockedReason && (
              <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                {openBlockedReason}
              </Box>
            )}
          </Box>
        )}

        <StickyActionBar
          sx={{ mx: { xs: -2, sm: -2.5 } }}
          context={barContext}
          status={
            dirty ? (
              <StatusMark tone="caution">Unsaved changes</StatusMark>
            ) : base ? (
              <Box component="span" sx={{ color: "text.muted" }}>
                Saved as version {base.version}, <DateTimeText iso={base.recorded_at} />
              </Box>
            ) : (
              <Box component="span" sx={{ color: "text.muted" }}>
                Not opened yet
              </Box>
            )
          }
        >
          {!consultationId ? (
            <Button type="submit" variant="primary" loading={busy} disabledReason={openBlockedReason}>
              Open consultation
            </Button>
          ) : status === "signed" ? (
            <Button type="submit" variant="primary" loading={busy} disabled={!dirty}>
              Save amendment
            </Button>
          ) : (
            <>
              <Button onClick={() => setSignOpen(true)} disabled={busy} disabledReason={busy ? null : signBlocked}>
                Sign consultation
              </Button>
              <Button type="submit" variant="primary" loading={busy} disabled={!dirty}>
                Save version
              </Button>
            </>
          )}
        </StickyActionBar>
      </Box>

      <ReasonDialog
        open={d.amendDraft !== null}
        onOpenChange={(o) => !o && d.closeAmendment()}
        title="Save amendment"
        description="The consultation is signed. Say why it is being amended; the reason is kept with the new version."
        label="Reason for the amendment"
        confirmLabel="Save amendment"
        tone="primary"
        onConfirm={d.saveAmendment}
      />

      <ConfirmDialog
        open={signOpen}
        onOpenChange={setSignOpen}
        title={patientName ? `Sign the consultation for ${patientName}?` : "Sign the consultation?"}
        confirmLabel="Sign consultation"
        onConfirm={d.sign}
        consequence={
          <Box sx={{ "& > :not(:last-child)": { mb: 1.5 } }}>
            <div>
              <Box component="p" sx={{ fontWeight: 500 }}>
                Diagnoses in version {base?.version}
              </Box>
              <Box sx={{ mt: 0.5 }}>
                <DiagnosisList diagnoses={baseContent.diagnoses} />
              </Box>
            </div>
            {notRecorded.length > 0 && <p>Not recorded: {notRecorded.join(", ")}.</p>}
            <p>
              Signing can&rsquo;t be undone. Later changes are saved as amendments with a reason; every version stays in
              the record.
            </p>
          </Box>
        }
      />
    </Box>
  );
}
