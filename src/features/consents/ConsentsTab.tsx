"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, openPdf } from "@/api/client";
import type { Consent, ConsentStatus } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  apiErrorToast,
  Button,
  Checkbox,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Menu,
  MenuItem,
  Notice,
  Person,
  ReasonDialog,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
  type Tone,
} from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { consentKindLabel, consentStatusLabel } from "@/lib/labels";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { invalidateConsents, useConsents } from "./api";
import { RecordConsentDialog, type ConsentPreset } from "./RecordConsentDialog";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";
import PrintRounded from "@mui/icons-material/PrintRounded";
import { toast } from "sonner";

const statusTone: Record<ConsentStatus, Tone> = {
  granted: "calm",
  refused: "alert",
  withdrawn: "muted",
  entered_in_error: "muted",
};

/**
 * Consents and refusals (guide 3.2): latest signed first, a withdrawn one struck through.
 * "Patient withdraws" is for a granted consent; a refusal is answered with a new
 * decision instead. "Recorded by mistake" is for whoever recorded it.
 */
export function ConsentsTab({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const [mistaken, setMistaken] = useState(false);
  const { data, error, refetch } = useConsents(patientId, mistaken);
  const [recording, setRecording] = useState<{ preset: ConsentPreset | null } | null>(null);
  const [lost, setLost] = useState(false);
  const [withdrawing, setWithdrawing] = useState<{ consent: Consent; mistake: boolean } | null>(null);
  const mayWrite = can("consents:write");

  if (error && !data) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading consents" />;

  const print = (c: Consent) =>
    openPdf(`/consents/${c.id}/pdf`, "consent.pdf").catch((err) => apiErrorToast(err, "The form didn't open"));

  const withdraw = async (reason: string) => {
    const { consent, mistake } = withdrawing!;
    try {
      await api.post(`/consents/${consent.id}/withdraw`, { reason, ...(mistake ? { entered_in_error: true } : {}) });
      toast.success(mistake ? "Marked as recorded by mistake" : "Consent withdrawn");
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateConsents(qc, patientId);
    }
  };

  const label = (c: Consent) => `${consentKindLabel[c.kind]}: ${c.procedure}`;

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      <Toolbar sx={{ justifyContent: "space-between" }}>
        <Checkbox checked={mistaken} onChange={(e) => setMistaken(e.target.checked)} label="Show records entered by mistake" />
        {mayWrite && (
          <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setRecording({ preset: null })}>
            Record consent or refusal
          </Button>
        )}
      </Toolbar>

      {lost && (
        <Notice
          tone="caution"
          title="The connection dropped while recording"
          action={
            <Button size="sm" variant="ghost" onClick={() => setLost(false)}>
              Dismiss
            </Button>
          }
        >
          It may have been saved.{" "}
          <ReloadCheck>Check the list below before recording it again.</ReloadCheck>
        </Notice>
      )}

      {data.length === 0 ? (
        <EmptyState title="No consents recorded">
          Record the patient&apos;s decision before an operation, a transfusion or an admission, then print the form
          for the signatures.
        </EmptyState>
      ) : (
        <Table label="Consents and refusals">
          <THead>
            <tr>
              <TH>Signed</TH>
              <TH>For</TH>
              <TH>Decision</TH>
              <TH>Signed by</TH>
              <TH>
                <Box component="span" sx={visuallyHidden}>
                  Actions
                </Box>
              </TH>
            </tr>
          </THead>
          <TBody>
            {data.map((c) => {
              const struck = c.withdrawal !== null;
              const mayWithdraw = mayWrite && !struck && c.decision === "granted";
              const mayRetract = mayWrite && !struck && c.recorded_by.id === user?.id;
              const mayRedo = mayWrite && !struck && c.decision === "refused";
              return (
                <TR key={c.id} muted={struck}>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <DateTimeText iso={c.signed_at} />
                  </TD>
                  <TD>
                    <Box sx={{ textDecoration: struck ? "line-through" : undefined }}>
                      <Box component="span" sx={{ fontWeight: 500 }}>
                        {consentKindLabel[c.kind]}
                      </Box>
                      : {c.procedure}
                    </Box>
                    {c.risks_explained && (
                      <Box sx={{ mt: 0.5, typography: "body2", color: "text.secondary" }}>Risks explained: {c.risks_explained}</Box>
                    )}
                    {c.explained_by && (
                      <Box sx={{ typography: "caption", color: "text.muted" }}>Explained by {c.explained_by.full_name}</Box>
                    )}
                    {c.withdrawal && (
                      <Box sx={{ mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                        {c.withdrawal.entered_in_error ? "Marked as recorded by mistake" : "Withdrawn by the patient"},{" "}
                        <DateTimeText iso={c.withdrawal.withdrawn_at} />, by <Person person={c.withdrawal.withdrawn_by} />:{" "}
                        {c.withdrawal.reason}
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <StatusMark tone={statusTone[c.status]}>{consentStatusLabel[c.status]}</StatusMark>
                  </TD>
                  <TD>
                    {c.signed_by === "patient" ? "The patient" : `${c.representative_name} (${c.representative_relationship})`}
                    {c.witness_name && <Box sx={{ typography: "caption", color: "text.muted" }}>Witness: {c.witness_name}</Box>}
                  </TD>
                  <TD sx={{ whiteSpace: "nowrap", textAlign: "right" }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<PrintRounded sx={{ fontSize: 16 }} />}
                      onClick={() => void print(c)}
                      aria-label={`Print the form: ${label(c)}`}
                    >
                      Print
                    </Button>
                    {(mayWithdraw || mayRetract || mayRedo) && (
                      <Menu
                        trigger={
                          <Button size="sm" variant="ghost" aria-label={`More for ${label(c)}`}>
                            <MoreHorizRounded sx={{ fontSize: 18 }} />
                          </Button>
                        }
                      >
                        {mayRedo && (
                          <MenuItem onSelect={() => setRecording({ preset: { kind: c.kind, procedure: c.procedure } })}>
                            Record a new decision
                          </MenuItem>
                        )}
                        {mayWithdraw && (
                          <MenuItem onSelect={() => setWithdrawing({ consent: c, mistake: false })}>Patient withdraws</MenuItem>
                        )}
                        {mayRetract && (
                          <MenuItem danger onSelect={() => setWithdrawing({ consent: c, mistake: true })}>
                            Recorded by mistake
                          </MenuItem>
                        )}
                      </Menu>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}

      <RecordConsentDialog
        open={!!recording}
        onOpenChange={(o) => !o && setRecording(null)}
        patientId={patientId}
        patientName={patientName}
        preset={recording?.preset ?? null}
        onLost={() => setLost(true)}
      />
      <ReasonDialog
        open={!!withdrawing}
        onOpenChange={(o) => !o && setWithdrawing(null)}
        title={
          withdrawing?.mistake
            ? "Mark as recorded by mistake?"
            : withdrawing
              ? `The patient withdraws their consent to ${withdrawing.consent.procedure}?`
              : ""
        }
        consequence={
          withdrawing?.mistake
            ? "It leaves the list and the overview, and stays in the record for the audit. Record the right one after."
            : "It stays on the list, struck through, and no longer counts as consent."
        }
        label={withdrawing?.mistake ? "What was wrong?" : "What did the patient say?"}
        confirmLabel={withdrawing?.mistake ? "Mark as mistake" : "Withdraw consent"}
        onConfirm={withdraw}
      />
    </Box>
  );
}
