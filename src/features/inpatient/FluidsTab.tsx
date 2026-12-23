"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError, type ApiError } from "@/api/client";
import type { Admission, FluidEntry, FluidKind } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import {
  Button,
  Checkbox,
  DateInput,
  DateTimeText,
  DayText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Input,
  LoadingBlock,
  PatientIdentity,
  Person,
  ReasonDialog,
  Section,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { useHospitalToday } from "@/lib/hooks";
import { fluidIntakeLabel, fluidKindLabel, fluidOutputLabel, options } from "@/lib/labels";
import { hospitalDayOf, hospitalInstant, hospitalTimeOf, hospitalToday } from "@/lib/time";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { stayKeys, useFluidChart } from "./api";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

const ml = (n: number) => `${n.toLocaleString("en-US")} ml`;
const signed = (n: number) => (n > 0 ? `+${ml(n)}` : n < 0 ? `−${ml(-n)}` : ml(0));
const numbers = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;

/**
 * The fluid chart (guide 3.15): each hospital day's intake, output and balance, and the
 * entries behind them. Nurses record (`nursing:write`) while the patient is in; whoever
 * recorded an entry withdraws a mistake, also later. Withdrawn entries never count.
 */
export function FluidsTab({ admission }: { admission: Admission }) {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [withdrawn, setWithdrawn] = useState(false);
  const [recording, setRecording] = useState(false);
  const [lost, setLost] = useState(false);
  const [withdrawing, setWithdrawing] = useState<FluidEntry | null>(null);
  const { data, error, refetch, isPlaceholderData } = useFluidChart(admission.id, withdrawn);
  const writes = can("nursing:write");
  const reload = () => void qc.invalidateQueries({ queryKey: stayKeys.fluidsOf(admission.id) });

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      {lost && <LostWriteNotice what="the entry was saved" onDismiss={() => setLost(false)} />}
      <Section
        title="Fluid balance"
        description="Per hospital day, newest first."
        actions={
          writes && admission.status === "admitted" ? (
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setRecording(true)}>
              Record fluid
            </Button>
          ) : undefined
        }
      >
        {error && !data ? (
          <ErrorNotice error={error} onRetry={() => refetch()} />
        ) : !data ? (
          <LoadingBlock label="Loading the fluid chart" />
        ) : data.days.length === 0 ? (
          <EmptyState title="Nothing charted yet">What the patient takes in and puts out, in ml.</EmptyState>
        ) : (
          <Table label="Fluid balance by day">
            <THead>
              <tr>
                <TH>Day</TH>
                <TH align="right">In</TH>
                <TH align="right">Out</TH>
                <TH align="right">Balance</TH>
              </tr>
            </THead>
            <TBody>
              {[...data.days].reverse().map((d) => (
                <TR key={d.day}>
                  <TD>
                    <DayText day={d.day} />
                    {d.day === today && " (so far)"}
                  </TD>
                  <TD align="right" sx={numbers}>
                    {ml(d.intake_ml)}
                  </TD>
                  <TD align="right" sx={numbers}>
                    {ml(d.output_ml)}
                  </TD>
                  <TD align="right" sx={{ ...numbers, fontWeight: 500 }}>
                    {signed(d.balance_ml)}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      {data && (
        <Section
          title="Entries"
          actions={<Checkbox checked={withdrawn} onChange={(e) => setWithdrawn(e.target.checked)} label="Show withdrawn entries" />}
        >
          {data.entries.length === 0 ? (
            <Box sx={{ typography: "body2", color: "text.secondary" }}>None.</Box>
          ) : (
            <Table label="Fluid entries" sx={{ opacity: isPlaceholderData ? 0.6 : 1 }}>
              <THead>
                <tr>
                  <TH>Measured</TH>
                  <TH>Fluid</TH>
                  <TH align="right">In</TH>
                  <TH align="right">Out</TH>
                  <TH>Recorded by</TH>
                  <TH>
                    <Box component="span" sx={visuallyHidden}>
                      Actions
                    </Box>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {[...data.entries].reverse().map((f) => {
                  const strike = f.withdrawal ? { textDecoration: "line-through" } : undefined;
                  return (
                    <TR key={f.id} muted={!!f.withdrawal}>
                      <TD>
                        <DateTimeText iso={f.measured_at} />
                      </TD>
                      <TD>
                        {fluidKindLabel[f.kind]}
                        {f.note && <Box sx={{ typography: "caption", color: "text.secondary" }}>{f.note}</Box>}
                        {f.withdrawal && (
                          <Box sx={{ mt: 0.5 }}>
                            <StatusMark tone="muted">Withdrawn</StatusMark>
                            <Box sx={{ mt: 0.5, typography: "caption", color: "text.muted" }}>
                              By <Person person={f.withdrawal.withdrawn_by} />: {f.withdrawal.reason}
                            </Box>
                          </Box>
                        )}
                      </TD>
                      <TD align="right" sx={{ ...numbers, ...strike }}>
                        {f.intake ? ml(f.volume_ml) : ""}
                      </TD>
                      <TD align="right" sx={{ ...numbers, ...strike }}>
                        {f.intake ? "" : ml(f.volume_ml)}
                      </TD>
                      <TD>
                        <Person person={f.recorded_by} />
                      </TD>
                      <TD align="right">
                        {writes && !f.withdrawal && f.recorded_by.id === user?.id && (
                          <Button size="sm" variant="ghost" onClick={() => setWithdrawing(f)} aria-label={`Withdraw ${fluidKindLabel[f.kind]}, ${ml(f.volume_ml)}`}>
                            Withdraw
                          </Button>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </Section>
      )}

      {recording && (
        <RecordFluidDialog
          admission={admission}
          onClose={() => setRecording(false)}
          onLost={() => {
            setLost(true);
            reload();
          }}
        />
      )}
      <ReasonDialog
        open={!!withdrawing}
        onOpenChange={(o) => !o && setWithdrawing(null)}
        title="Withdraw this entry?"
        consequence={
          withdrawing && `${fluidKindLabel[withdrawing.kind]}, ${ml(withdrawing.volume_ml)}, no longer counts in the day's balance. It stays on the chart as withdrawn.`
        }
        confirmLabel="Withdraw entry"
        onConfirm={async (reason) => {
          await api.post(`/admissions/${admission.id}/fluids/${withdrawing!.id}/withdrawal`, { reason });
          reload();
          toast.success("Entry withdrawn");
        }}
      />
    </Box>
  );
}

function RecordFluidDialog({ admission, onClose, onLost }: { admission: Admission; onClose: () => void; onLost: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<FluidKind | "">("");
  const [volume, setVolume] = useState("");
  const [note, setNote] = useState("");
  const [earlier, setEarlier] = useState(false);
  const [day, setDay] = useState(hospitalToday);
  const [time, setTime] = useState(() => hospitalTimeOf());
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const today = hospitalToday();
  const firstDay = hospitalDayOf(admission.admitted_at);
  const n = /^\d+$/.test(volume.trim()) ? Number(volume) : 0;
  const problems: Record<string, string | undefined> = {
    kind: kind ? undefined : "Choose what it was.",
    volume_ml: n >= 1 && n <= 10_000 ? undefined : "In whole ml, from 1 to 10,000.",
    measured_at: !earlier
      ? undefined
      : !day || !time
        ? "Choose the day and time."
        : day > today || (day === today && time > hospitalTimeOf())
          ? "Can't be in the future."
          : day < firstDay || (day === firstDay && time < hospitalTimeOf(admission.admitted_at))
            ? "The patient wasn't admitted yet."
            : undefined,
    note: note.trim().length > 300 ? "At most 300 characters." : undefined,
  };
  const server: Record<string, string> = isApiError(error)
    ? Object.fromEntries((error as ApiError).fields.filter((f) => f.loc.length === 2).map((f) => [String(f.loc[1]), f.msg]))
    : {};
  const shown = (k: string) => (touched ? problems[k] : undefined) ?? server[k];

  const save = async () => {
    setTouched(true);
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true);
    setError(null);
    try {
      await api.post<FluidEntry>(`/admissions/${admission.id}/fluids`, {
        kind,
        volume_ml: n,
        ...(earlier ? { measured_at: hospitalInstant(day, time) } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      void qc.invalidateQueries({ queryKey: stayKeys.fluidsOf(admission.id) });
      toast.success(`${fluidKindLabel[kind as FluidKind]}, ${ml(n)}, recorded`);
      onClose();
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.networkError) {
        onLost();
        onClose();
      } else setError(err);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      dismissable={!busy}
      confirmDiscard={!!volume.trim()}
      title="Record fluid"
      description={<PatientIdentity size="sm" patient={admission.patient} />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Go back
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={busy}>
            Record
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={error} />
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { sm: "3fr 2fr" } }}>
          <Field label="Fluid" htmlFor="fluid-kind" required error={shown("kind")}>
            <Select {...fieldAria("fluid-kind", shown("kind"))} value={kind} onChange={(e) => setKind(e.target.value as FluidKind | "")}>
              <option value="">Choose…</option>
              <optgroup label="In">
                {options(fluidIntakeLabel).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Out">
                {options(fluidOutputLabel).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            </Select>
          </Field>
          <Field label="Volume (ml)" htmlFor="fluid-volume" required error={shown("volume_ml")}>
            <Input {...fieldAria("fluid-volume", shown("volume_ml"))} inputMode="numeric" value={volume} onChange={(e) => setVolume(e.target.value)} autoComplete="off" sx={{ fontVariantNumeric: "tabular-nums" }} />
          </Field>
        </Box>
        <Field label="Note" htmlFor="fluid-note" optional error={shown("note")} hint="E.g. “Normal saline”.">
          <Input {...fieldAria("fluid-note", shown("note"), true)} value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
        </Field>
        <Checkbox checked={earlier} onChange={(e) => setEarlier(e.target.checked)} label="Measured earlier, not just now" />
        {earlier && (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "1fr 1fr", maxWidth: "420px" }}>
            <Field label="Measured on" htmlFor="fluid-day" required error={shown("measured_at")}>
              <DateInput id="fluid-day" value={day} min={firstDay} max={today} onChange={(e) => setDay(e.target.value)} />
            </Field>
            <Field label="At" htmlFor="fluid-time" required>
              <Input id="fluid-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </Box>
        )}
      </Box>
    </Dialog>
  );
}
