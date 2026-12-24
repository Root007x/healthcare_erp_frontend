"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { DoseStatus, ForecastDose, Immunization } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DayText,
  EmptyState,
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
  Toolbar,
  TR,
  type Tone,
} from "@/components/ui";
import { ReloadCheck } from "@/components/ReloadCheck";
import { doseStatusLabel, vaccinationSiteLabel } from "@/lib/labels";
import { invalidateVaccinations, useImmunizationChart } from "./api";
import { RecordDoseDialog, type DosePreset } from "./RecordDoseDialog";
import { visuallyHidden } from "@/theme/visuallyHidden";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import { toast } from "sonner";

const statusTone: Record<DoseStatus, Tone> = {
  given: "calm",
  overdue: "alert",
  due: "caution",
  upcoming: "neutral",
  no_birth_date: "muted",
};

/**
 * The patient's vaccinations (guide 3.2, `immunizations:read`): each schedule that applies
 * to them dose by dose (given, overdue, due, upcoming), and the doses on record. Every
 * view is audited.
 */
export function VaccinationsTab({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const [withdrawn, setWithdrawn] = useState(false);
  const { data, error, refetch } = useImmunizationChart(patientId, withdrawn);
  const [recording, setRecording] = useState<{ preset: DosePreset | null } | null>(null);
  const [lost, setLost] = useState(false);
  const [withdrawing, setWithdrawing] = useState<Immunization | null>(null);
  const mayRecord = can("immunizations:write");

  if (error && !data) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading vaccinations" />;

  const noBirthDate = data.schedules.some((s) => s.doses.some((d) => d.status === "no_birth_date"));

  const withdraw = async (reason: string) => {
    try {
      await api.post(`/patients/${patientId}/immunizations/${withdrawing!.id}/withdraw`, { reason });
      toast.success("Vaccination withdrawn");
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateVaccinations(qc, patientId);
    }
  };

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      <Toolbar sx={{ justifyContent: "flex-end" }}>
        {mayRecord && (
          <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setRecording({ preset: null })}>
            Record a vaccination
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
          The dose may have been saved.{" "}
          <ReloadCheck>Check the chart below before recording it again.</ReloadCheck>
        </Notice>
      )}
      {noBirthDate && (
        <Notice tone="caution" title="No birth date">
          Due dates need the patient&apos;s birth date. Ask the front desk to add it on the patient&apos;s details.
        </Notice>
      )}
      {data.birth_date_estimated && (
        <Notice tone="info" title="Estimated birth date">
          The due dates come from an estimated age, so they are approximate.
        </Notice>
      )}

      {data.schedules.length === 0 ? (
        <EmptyState title="No schedules apply">
          None of the hospital&apos;s vaccination schedules covers this patient (by sex or age). Doses can still be
          recorded.
        </EmptyState>
      ) : (
        data.schedules.map((s) => (
          <Section key={s.schedule.id} title={s.schedule.name}>
            <Table label={s.schedule.name}>
              <THead>
                <tr>
                  <TH>Vaccine</TH>
                  <TH>Status</TH>
                  <TH>Due</TH>
                  <TH>Given</TH>
                  <TH>
                    <Box component="span" sx={visuallyHidden}>
                      Actions
                    </Box>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {s.doses.map((d) => (
                  <ForecastRow
                    key={`${d.vaccine.id}-${d.dose_number}`}
                    d={d}
                    onRecord={
                      mayRecord && d.status !== "given"
                        ? () => setRecording({ preset: { vaccineId: d.vaccine.id, doseNumber: d.dose_number } })
                        : undefined
                    }
                  />
                ))}
              </TBody>
            </Table>
          </Section>
        ))
      )}

      <Section
        title="Doses on record"
        actions={
          <Checkbox checked={withdrawn} onChange={(e) => setWithdrawn(e.target.checked)} label="Show withdrawn" />
        }
      >
        {data.records.length === 0 ? (
          <Box component="p" sx={{ m: 0, color: "text.muted" }}>
            None recorded
          </Box>
        ) : (
          <Table label="Doses on record">
            <THead>
              <tr>
                <TH>Given</TH>
                <TH>Vaccine</TH>
                <TH>Where</TH>
                <TH>Recorded by</TH>
                <TH>
                  <Box component="span" sx={visuallyHidden}>
                    Actions
                  </Box>
                </TH>
              </tr>
            </THead>
            <TBody>
              {data.records.map((r) => (
                <TR key={r.id} muted={r.entered_in_error}>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <Box component="span" sx={{ textDecoration: r.entered_in_error ? "line-through" : undefined }}>
                      <DayText day={r.given_on} />
                    </Box>
                  </TD>
                  <TD>
                    <Box sx={{ fontWeight: 500, textDecoration: r.entered_in_error ? "line-through" : undefined }}>
                      {r.vaccine.name} dose {r.dose_number}
                    </Box>
                    {r.withdrawal && (
                      <Box sx={{ mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                        <StatusMark tone="muted">Withdrawn</StatusMark> by <Person person={r.withdrawal.withdrawn_by} />:{" "}
                        {r.withdrawal.reason}
                      </Box>
                    )}
                    {r.notes && <Box sx={{ mt: 0.5, typography: "body2", color: "text.secondary" }}>{r.notes}</Box>}
                  </TD>
                  <TD>
                    {r.given_here ? "Given here" : "From the patient's card"}
                    {(r.batch_number || r.site) && (
                      <Box sx={{ typography: "caption", color: "text.muted" }}>
                        {[r.batch_number && `Batch ${r.batch_number}`, r.site && vaccinationSiteLabel[r.site]].filter(Boolean).join(" · ")}
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <Person person={r.recorded_by} />
                  </TD>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    {mayRecord && !r.entered_in_error && r.recorded_by.id === user?.id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setWithdrawing(r)}
                        aria-label={`Withdraw ${r.vaccine.name} dose ${r.dose_number}`}
                      >
                        Withdraw
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <RecordDoseDialog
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
        title={withdrawing ? `Withdraw ${withdrawing.vaccine.name} dose ${withdrawing.dose_number}?` : "Withdraw"}
        consequence="It stays on record, struck through, and no longer counts on the schedule. Then record the right dose."
        label="Why is it wrong?"
        confirmLabel="Withdraw dose"
        onConfirm={withdraw}
      />
    </Box>
  );
}

function ForecastRow({ d, onRecord }: { d: ForecastDose; onRecord?: () => void }) {
  const label = `${d.vaccine.name} dose ${d.dose_number}`;
  return (
    <TR>
      <TD sx={{ fontWeight: 500 }}>{label}</TD>
      <TD>
        <StatusMark tone={statusTone[d.status]}>{doseStatusLabel[d.status]}</StatusMark>
      </TD>
      <TD sx={{ whiteSpace: "nowrap" }}>{d.due_on ? <DayText day={d.due_on} /> : <Box component="span" sx={{ color: "text.muted" }}>–</Box>}</TD>
      <TD sx={{ whiteSpace: "nowrap" }}>
        {d.given ? (
          <>
            <DayText day={d.given.given_on} />
            <Box component="span" sx={{ typography: "caption", color: "text.muted" }}>
              {" "}
              {d.given.given_here ? "here" : "from card"}
            </Box>
          </>
        ) : null}
      </TD>
      <TD sx={{ whiteSpace: "nowrap" }}>
        {onRecord && (
          <Button size="sm" variant={d.status === "overdue" || d.status === "due" ? "secondary" : "ghost"} onClick={onRecord} aria-label={`Record ${label}`}>
            Record
          </Button>
        )}
      </TD>
    </TR>
  );
}
