"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, openPdf } from "@/api/client";
import type { BirthRecord, DeathRecord, Patient } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  apiErrorToast,
  Button,
  DateTimeText,
  ErrorNotice,
  LoadingBlock,
  Notice,
  Person,
  ReasonDialog,
  Section,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { birthOutcomeLabel, deathMannerLabel, deathPlaceLabel, deliveryMethodLabel, sexLabel } from "@/lib/labels";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { invalidateVitalRecords, useBirths, useDeaths } from "./api";
import { RecordBirthDialog } from "./RecordBirthDialog";
import { RecordDeathDialog } from "./RecordDeathDialog";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import PrintRounded from "@mui/icons-material/PrintRounded";
import { toast } from "sonner";

type Cancelling = { kind: "birth"; record: BirthRecord } | { kind: "death"; record: DeathRecord };

/**
 * Births and deaths (guide 3.2, `vital_records:read`). Births are listed on the mother's
 * chart; the death is certified by a doctor signed in. Records never change: a mistake
 * is cancelled (a birth by whoever recorded it, a death by any doctor) and recorded
 * again under a new number.
 */
export function BirthsDeathsTab({ patient }: { patient: Patient }) {
  const { can, user, doctorId } = useAuth();
  const qc = useQueryClient();
  const deaths = useDeaths(patient.id);
  const births = useBirths(patient.id);
  const [recordingBirth, setRecordingBirth] = useState(false);
  const [recordingDeath, setRecordingDeath] = useState(false);
  const [lost, setLost] = useState(false);
  const [cancelling, setCancelling] = useState<Cancelling | null>(null);
  const mayCertify = can("deaths:certify") && !!doctorId;
  const live = deaths.data?.find((d) => !d.cancellation);
  const showBirths = patient.sex === "female" || (births.data?.length ?? 0) > 0;

  const print = (path: string, name: string) => openPdf(path, name).catch((err) => apiErrorToast(err, "It didn't open"));

  const cancel = async (reason: string) => {
    const c = cancelling!;
    try {
      await api.post(`/${c.kind}-records/${c.record.id}/cancel`, { reason });
      toast.success(`${c.record.number} cancelled`);
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateVitalRecords(qc, patient.id);
    }
  };

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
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
          It may have been saved. Check the lists below before recording it again.
        </Notice>
      )}

      <Section
        title="Death"
        actions={
          mayCertify && deaths.data && !live ? (
            <Button variant="secondary" onClick={() => setRecordingDeath(true)}>
              Certify death
            </Button>
          ) : undefined
        }
      >
        {deaths.error && !deaths.data ? (
          <ErrorNotice error={deaths.error} onRetry={() => deaths.refetch()} />
        ) : !deaths.data ? (
          <LoadingBlock label="Loading" />
        ) : deaths.data.length === 0 ? (
          <Box component="p" sx={{ m: 0, color: "text.muted" }}>
            No death recorded.
            {can("deaths:certify") && !doctorId && " Only a doctor signed in to their own account can certify one."}
          </Box>
        ) : (
          <Table label="Death records">
            <THead>
              <tr>
                <TH>Number</TH>
                <TH>Died</TH>
                <TH>Cause</TH>
                <TH>Certified by</TH>
                <TH>
                  <Box component="span" sx={visuallyHidden}>
                    Actions
                  </Box>
                </TH>
              </tr>
            </THead>
            <TBody>
              {deaths.data.map((d) => (
                <TR key={d.id} muted={!!d.cancellation}>
                  <TD sx={{ whiteSpace: "nowrap", fontFamily: "monospace" }}>
                    {d.number}
                    {d.cancellation && (
                      <Box>
                        <StatusMark tone="muted">Cancelled</StatusMark>
                      </Box>
                    )}
                  </TD>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <DateTimeText iso={d.died_at} />
                    <Box sx={{ typography: "caption", color: "text.muted" }}>{deathPlaceLabel[d.place]}</Box>
                  </TD>
                  <TD>
                    <Box sx={{ textDecoration: d.cancellation ? "line-through" : undefined }}>
                      <Box sx={{ fontWeight: 500 }}>{d.immediate_cause}</Box>
                      {[d.due_to_1, d.due_to_2, d.due_to_3].filter(Boolean).map((c) => (
                        <Box key={c} sx={{ typography: "body2", color: "text.secondary" }}>
                          due to {c}
                        </Box>
                      ))}
                      {d.other_conditions && (
                        <Box sx={{ typography: "body2", color: "text.secondary" }}>Also: {d.other_conditions}</Box>
                      )}
                      <Box sx={{ typography: "caption", color: "text.muted" }}>Manner: {deathMannerLabel[d.manner]}</Box>
                    </Box>
                    {d.cancellation && <CancelNote c={d.cancellation} />}
                  </TD>
                  <TD>{d.certified_by.full_name}</TD>
                  <TD sx={{ whiteSpace: "nowrap", textAlign: "right" }}>
                    <Button size="sm" variant="ghost" icon={<PrintRounded sx={{ fontSize: 16 }} />} onClick={() => void print(`/death-records/${d.id}/pdf`, `${d.number}.pdf`)} aria-label={`Print ${d.number}`}>
                      Print
                    </Button>
                    {mayCertify && !d.cancellation && (
                      <Button size="sm" variant="quiet-danger" onClick={() => setCancelling({ kind: "death", record: d })} aria-label={`Cancel ${d.number}`}>
                        Cancel
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      {showBirths && (
        <Section
          title="Babies born to this patient"
          description="Each baby is its own record; twins are two. A baby is registered as a patient separately."
          actions={
            can("births:record") ? (
              <Button variant="secondary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setRecordingBirth(true)}>
                Record a birth
              </Button>
            ) : undefined
          }
        >
          {births.error && !births.data ? (
            <ErrorNotice error={births.error} onRetry={() => births.refetch()} />
          ) : !births.data ? (
            <LoadingBlock label="Loading" />
          ) : births.data.length === 0 ? (
            <Box component="p" sx={{ m: 0, color: "text.muted" }}>
              None recorded
            </Box>
          ) : (
            <Table label="Birth records">
              <THead>
                <tr>
                  <TH>Number</TH>
                  <TH>Born</TH>
                  <TH>Baby</TH>
                  <TH>Recorded by</TH>
                  <TH>
                    <Box component="span" sx={visuallyHidden}>
                      Actions
                    </Box>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {births.data.map((b) => (
                  <TR key={b.id} muted={!!b.cancellation}>
                    <TD sx={{ whiteSpace: "nowrap", fontFamily: "monospace" }}>
                      {b.number}
                      {b.cancellation && (
                        <Box>
                          <StatusMark tone="muted">Cancelled</StatusMark>
                        </Box>
                      )}
                    </TD>
                    <TD sx={{ whiteSpace: "nowrap" }}>
                      <DateTimeText iso={b.born_at} />
                      {b.birth_order > 1 && <Box sx={{ typography: "caption", color: "text.muted" }}>Birth order {b.birth_order}</Box>}
                    </TD>
                    <TD>
                      <Box sx={{ textDecoration: b.cancellation ? "line-through" : undefined }}>
                        <Box>
                          {b.outcome === "stillbirth" ? (
                            <StatusMark tone="alert">{birthOutcomeLabel[b.outcome]}</StatusMark>
                          ) : (
                            <Box component="span" sx={{ fontWeight: 500 }}>
                              {b.baby_name ?? birthOutcomeLabel[b.outcome]}
                            </Box>
                          )}
                          , {sexLabel[b.sex].toLowerCase()}, {b.weight_grams} g
                        </Box>
                        <Box sx={{ typography: "body2", color: "text.secondary" }}>
                          {deliveryMethodLabel[b.delivery_method]}
                          {b.gestation_weeks ? `, ${b.gestation_weeks} weeks` : ""}
                          {b.attended_by ? `. Attended by ${b.attended_by.full_name}` : ""}
                        </Box>
                        {b.notes && <Box sx={{ typography: "body2", color: "text.secondary" }}>{b.notes}</Box>}
                      </Box>
                      {b.cancellation && <CancelNote c={b.cancellation} />}
                    </TD>
                    <TD>
                      <Person person={b.recorded_by} />
                    </TD>
                    <TD sx={{ whiteSpace: "nowrap", textAlign: "right" }}>
                      <Button size="sm" variant="ghost" icon={<PrintRounded sx={{ fontSize: 16 }} />} onClick={() => void print(`/birth-records/${b.id}/pdf`, `${b.number}.pdf`)} aria-label={`Print ${b.number}`}>
                        Print
                      </Button>
                      {can("births:record") && !b.cancellation && b.recorded_by.id === user?.id && (
                        <Button size="sm" variant="quiet-danger" onClick={() => setCancelling({ kind: "birth", record: b })} aria-label={`Cancel ${b.number}`}>
                          Cancel
                        </Button>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>
      )}

      <RecordBirthDialog open={recordingBirth} onOpenChange={setRecordingBirth} patientId={patient.id} motherName={patient.full_name} onLost={() => setLost(true)} />
      <RecordDeathDialog open={recordingDeath} onOpenChange={setRecordingDeath} patientId={patient.id} patientName={patient.full_name} onLost={() => setLost(true)} />
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={cancelling ? `Cancel ${cancelling.record.number} as recorded by mistake?` : ""}
        consequence={
          cancelling?.kind === "death"
            ? "The patient counts as alive again: they can be booked and get texts. The record stays, marked cancelled. If they did die, certify it again correctly."
            : "The record stays, marked cancelled, and prints as such. Record the birth again correctly."
        }
        label="What was wrong?"
        confirmLabel="Cancel record"
        onConfirm={cancel}
      />
    </Box>
  );
}

function CancelNote({ c }: { c: NonNullable<BirthRecord["cancellation"]> }) {
  return (
    <Box sx={{ mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
      Cancelled <DateTimeText iso={c.cancelled_at} /> by <Person person={c.cancelled_by} />: {c.reason}
    </Box>
  );
}
