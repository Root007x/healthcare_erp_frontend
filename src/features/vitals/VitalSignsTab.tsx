"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { VitalSigns } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  Checkbox,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Notice,
  Pagination,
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
} from "@/components/ui";
import { bloodPressure } from "@/lib/vitals";
import { invalidateVitals, useVitals } from "./api";
import { RecordVitalsDialog } from "./RecordVitalsDialog";
import { visuallyHidden } from "@/theme/visuallyHidden";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";
import { toast } from "sonner";

const LIMIT = 25;

/** The patient's vital signs, newest first (`vitals:read`; every view is audited). */
export function VitalSignsTab({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const [withdrawn, setWithdrawn] = useState(false);
  const [offset, setOffset] = useState(0);
  const [recording, setRecording] = useState(false);
  const [lost, setLost] = useState(false);
  const [withdrawing, setWithdrawing] = useState<VitalSigns | null>(null);
  const { data, error, refetch, isPlaceholderData } = useVitals(patientId, withdrawn, offset, LIMIT);

  const withdraw = async (reason: string) => {
    try {
      await api.post(`/patients/${patientId}/vitals/${withdrawing!.id}/withdraw`, { reason });
      toast.success("Reading withdrawn");
    } finally {
      // Also after an error: a lost answer may have saved it.
      void invalidateVitals(qc, patientId);
    }
  };

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
      <Toolbar sx={{ justifyContent: "space-between" }}>
        <Checkbox
          checked={withdrawn}
          onChange={(e) => {
            setWithdrawn(e.target.checked);
            setOffset(0);
          }}
          label="Show withdrawn readings"
        />
        {can("vitals:write") && (
          <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setRecording(true)}>
            Record vital signs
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
          The reading may have been saved. Check the list below before recording it again.
        </Notice>
      )}

      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading vital signs" />
      ) : data.total === 0 ? (
        <EmptyState title="No vital signs recorded">Readings the nurses and doctors take show here, newest first.</EmptyState>
      ) : (
        <>
          <Table label="Vital signs" sx={{ opacity: isPlaceholderData ? 0.6 : 1 }}>
            <THead>
              <tr>
                <TH>Taken</TH>
                <UnitHead label="BP" unit="mmHg" />
                <UnitHead label="Pulse" unit="/min" />
                <UnitHead label="Resp" unit="/min" />
                <UnitHead label="Temp" unit="°C" />
                <UnitHead label="SpO₂" unit="%" />
                <UnitHead label="Weight" unit="kg" />
                <UnitHead label="Height" unit="cm" />
                <UnitHead label="BMI" unit="kg/m²" />
                <UnitHead label="Glucose" unit="mmol/L" />
                <UnitHead label="Pain" unit="0–10" />
                <TH>Recorded by</TH>
                <TH>
                  <Box component="span" sx={visuallyHidden}>
                    Actions
                  </Box>
                </TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((r) => (
                <TR key={r.id} muted={r.entered_in_error}>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <DateTimeText iso={r.measured_at} />
                    {r.withdrawal && (
                      <Box sx={{ mt: 0.5, whiteSpace: "normal", minWidth: "220px" }}>
                        <StatusMark tone="muted">Withdrawn</StatusMark>
                        <Box sx={{ mt: 0.5, fontSize: "0.8125rem", color: "text.muted" }}>
                          By <Person person={r.withdrawal.withdrawn_by} />: {r.withdrawal.reason}
                        </Box>
                      </Box>
                    )}
                  </TD>
                  <Num strike={r.entered_in_error}>{bloodPressure(r)}</Num>
                  <Num strike={r.entered_in_error}>{r.pulse_bpm}</Num>
                  <Num strike={r.entered_in_error}>{r.respiratory_rate}</Num>
                  <Num strike={r.entered_in_error}>{r.temperature_c}</Num>
                  <Num strike={r.entered_in_error}>{r.spo2_percent}</Num>
                  <Num strike={r.entered_in_error}>{r.weight_kg}</Num>
                  <Num strike={r.entered_in_error}>{r.height_cm}</Num>
                  <Num strike={r.entered_in_error}>{r.bmi}</Num>
                  <Num strike={r.entered_in_error}>{r.blood_glucose_mmol_l}</Num>
                  <Num strike={r.entered_in_error}>{r.pain_score}</Num>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <Person person={r.recorded_by} />
                  </TD>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    {can("vitals:write") && !r.entered_in_error && r.recorded_by.id === user?.id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setWithdrawing(r)}
                        aria-label={`Withdraw the reading taken ${new Date(r.measured_at).toLocaleString()}`}
                      >
                        Withdraw
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="readings" />
        </>
      )}

      <RecordVitalsDialog
        open={recording}
        onOpenChange={setRecording}
        patientId={patientId}
        patientName={patientName}
        onLost={() => setLost(true)}
      />
      <ReasonDialog
        open={!!withdrawing}
        onOpenChange={(o) => !o && setWithdrawing(null)}
        title="Withdraw this reading?"
        consequence="It stays on record, struck through and hidden from the chart. Record the right values as a new reading."
        label="Why is it wrong?"
        confirmLabel="Withdraw reading"
        onConfirm={withdraw}
      />
    </Box>
  );
}

function Num({ children, strike }: { children: string | number | null | undefined; strike?: boolean }) {
  return (
    <TD align="right" sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", textDecoration: strike ? "line-through" : undefined }}>
      {children ?? (
        <Box component="span" sx={{ color: "text.muted" }} aria-label="Not taken">
          –
        </Box>
      )}
    </TD>
  );
}

function UnitHead({ label, unit }: { label: string; unit: string }) {
  return (
    <TH align="right" sx={{ whiteSpace: "nowrap" }}>
      {label}
      <Box component="span" sx={{ display: "block", typography: "caption", color: "text.muted", fontWeight: 400 }}>
        {unit}
      </Box>
    </TH>
  );
}
