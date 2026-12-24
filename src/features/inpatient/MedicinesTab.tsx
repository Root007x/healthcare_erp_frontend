"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { Admission, MedicationDose, MedicationOrder } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import {
  Button,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  OverriddenWarnings,
  Person,
  ReasonDialog,
  Section,
  StatusMark,
} from "@/components/ui";
import { AllergyBanner } from "@/features/clinical/AllergyBanner";
import { routeLabel, wardDoseStatusLabel } from "@/lib/labels";
import { medicineLabel } from "@/lib/medicine";
import { invalidateMedicines, useMedicationChart } from "./api";
import { ChartDoseDialog, lastGiven, OrderMedicineDialog } from "./MedicineDialogs";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/** Doses shown before "Show all". */
const RECENT = 4;

/**
 * The medicine chart (guide 3.15): doctors order and stop, nurses chart each dose. Orders
 * carry no due times, so each shows its frequency and the last dose given, and the nurse
 * judges. Nothing is edited: a wrong dose is withdrawn by whoever charted it.
 */
export function MedicinesTab({ admission }: { admission: Admission }) {
  const { can, user, doctorId } = useAuth();
  const qc = useQueryClient();
  const { data, error, refetch } = useMedicationChart(admission.id);
  const [ordering, setOrdering] = useState(false);
  const [lost, setLost] = useState<string | null>(null);
  // Ids, so an open dialog always reads the latest chart.
  const [charting, setCharting] = useState<string | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<{ order: string; dose: string } | null>(null);

  const open = admission.status === "admitted";
  const prescribes = !!doctorId && can("prescriptions:write");
  const nurses = can("nursing:write");
  const reload = () => invalidateMedicines(qc, admission.id, admission.patient.id);
  const wasLost = (what: string) => {
    setLost(what);
    void reload();
  };

  const orders = data?.orders ?? [];
  const running = orders.filter((o) => o.active);
  const ended = orders.filter((o) => !o.active);
  const find = (id: string | null) => orders.find((o) => o.id === id) ?? null;
  const stop = find(stopping);
  const chart = find(charting);

  const list = (rows: MedicationOrder[]) => (
    <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 2.5, pt: 2.5, borderTop: 1, borderColor: "divider" } }}>
      {rows.map((o) => (
        <li key={o.id}>
          <Order
            order={o}
            userId={user?.id}
            onChart={o.active && nurses ? () => setCharting(o.id) : undefined}
            onStop={
              // Guide 3.15: whoever ordered it, or the stay's doctor.
              o.active && prescribes && (o.ordered_by.id === user?.id || doctorId === admission.doctor.id)
                ? () => setStopping(o.id)
                : undefined
            }
            onWithdraw={nurses ? (d) => setWithdrawing({ order: o.id, dose: d.id }) : undefined}
          />
        </li>
      ))}
    </Box>
  );

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      {can("medical_history:read") && <AllergyBanner patientId={admission.patient.id} sx={{}} />}
      {lost && <LostWriteNotice what={lost} onDismiss={() => setLost(null)} />}
      <Section
        title="Running medicines"
        description={open ? "Each runs until a doctor stops it or the patient leaves." : undefined}
        actions={
          open && prescribes ? (
            <Button variant="primary" icon={<AddRounded sx={{ fontSize: 18 }} />} onClick={() => setOrdering(true)}>
              Order a medicine
            </Button>
          ) : undefined
        }
      >
        {error && !data ? (
          <ErrorNotice error={error} onRetry={() => refetch()} />
        ) : !data ? (
          <LoadingBlock label="Loading the medicine chart" />
        ) : running.length === 0 ? (
          <EmptyState title="No medicine is running">{open ? "A doctor orders medicines for the ward here." : "The stay has ended."}</EmptyState>
        ) : (
          list(running)
        )}
      </Section>
      {ended.length > 0 && <Section title="Ended">{list(ended)}</Section>}

      {ordering && (
        <OrderMedicineDialog
          admission={admission}
          onClose={() => setOrdering(false)}
          onSaved={reload}
          onLost={() => wasLost("the medicine was ordered")}
        />
      )}
      {chart && (
        <ChartDoseDialog
          admission={admission}
          order={chart}
          onClose={() => setCharting(null)}
          onSaved={reload}
          onLost={() => wasLost("the dose was charted")}
        />
      )}
      <ReasonDialog
        open={!!stop}
        onOpenChange={(o) => !o && setStopping(null)}
        title={`Stop ${stop?.medicine.name ?? "this medicine"}?`}
        consequence="No more doses can be charted and the pharmacy stops supplying it. To start again, order it again."
        confirmLabel="Stop medicine"
        onConfirm={async (reason) => {
          try {
            await api.post(`/admissions/${admission.id}/medications/${stopping}/stop`, { reason });
            toast.success("Medicine stopped");
          } finally {
            // Also after an error: a lost answer may have saved it.
            void reload();
          }
        }}
      />
      <ReasonDialog
        open={!!withdrawing}
        onOpenChange={(o) => !o && setWithdrawing(null)}
        title="Withdraw this dose?"
        consequence="It stays on the chart, marked as withdrawn."
        confirmLabel="Withdraw dose"
        onConfirm={async (reason) => {
          try {
            await api.post(`/admissions/${admission.id}/medications/${withdrawing!.order}/doses/${withdrawing!.dose}/withdrawal`, { reason });
            toast.success("Dose withdrawn");
          } finally {
            // Also after an error: a lost answer may have saved it.
            void reload();
          }
        }}
      />
    </Box>
  );
}

function Order({
  order: o,
  userId,
  onChart,
  onStop,
  onWithdraw,
}: {
  order: MedicationOrder;
  userId?: string;
  onChart?: () => void;
  onStop?: () => void;
  onWithdraw?: (d: MedicationDose) => void;
}) {
  const [all, setAll] = useState(false);
  const name = medicineLabel(o.medicine);
  const last = lastGiven(o);
  const doses = [...o.doses].reverse();
  const shown = all ? doses : doses.slice(0, RECENT);
  return (
    <article aria-label={name}>
      <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", gap: 1.5 }}>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
            <Box component="h3" sx={{ m: 0, fontSize: "1rem", fontWeight: 600 }}>
              {name}
            </Box>
            {o.as_needed && <StatusMark tone="calm">As needed</StatusMark>}
            {o.stop ? <StatusMark tone="muted">Stopped</StatusMark> : !o.active && <StatusMark tone="muted">Ended with the stay</StatusMark>}
          </Box>
          <Box sx={{ mt: 0.25 }}>
            {o.dose}, {routeLabel[o.route].toLowerCase()}, {o.frequency}
          </Box>
          {o.instructions && <Box sx={{ typography: "body2" }}>{o.instructions}</Box>}
        </Box>
        {(onChart || onStop) && (
          <Box sx={{ display: "flex", gap: 1 }}>
            {onStop && (
              <Button size="sm" variant="quiet-danger" onClick={onStop} aria-label={`Stop ${name}`}>
                Stop
              </Button>
            )}
            {onChart && (
              <Button size="sm" onClick={onChart} aria-label={`Chart a dose of ${name}`}>
                Chart a dose
              </Button>
            )}
          </Box>
        )}
      </Box>
      <Box sx={{ mt: 1, typography: "body2" }}>
        {last ? (
          <>
            Last given{" "}
            <Box component="span" sx={{ fontWeight: 600 }}>
              <DateTimeText iso={last.at} />
            </Box>
          </>
        ) : (
          "No dose given yet"
        )}
        <Box component="span" sx={{ color: "text.secondary" }}>
          {" · "}
          {o.supplied === 0 ? "nothing supplied by the pharmacy" : `${o.supplied} ${o.supplied === 1 ? "unit" : "units"} supplied by the pharmacy`}
        </Box>
      </Box>
      <Box sx={{ mt: 0.25, typography: "caption", color: "text.secondary" }}>
        Ordered by {o.doctor.full_name}, <DateTimeText iso={o.ordered_at} />
      </Box>
      {o.stop && (
        <Box sx={{ mt: 0.25, typography: "caption", color: "text.secondary" }}>
          Stopped by <Person person={o.stop.stopped_by} />, <DateTimeText iso={o.stop.stopped_at} />: {o.stop.reason}
        </Box>
      )}
      {o.override_reason && (
        <Box sx={{ mt: 1 }}>
          <OverriddenWarnings reason={o.override_reason} warnings={o.overridden_warnings} who="Ordered" />
        </Box>
      )}
      {shown.length > 0 && (
        <Box component="ul" aria-label={`Doses of ${name}, latest first`} sx={{ m: 0, mt: 1.25, p: 0, listStyle: "none" }}>
          {shown.map((d) => (
            <Box
              component="li"
              key={d.id}
              sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 0.25, py: 0.5, minHeight: 36, typography: "body2" }}
            >
              <StatusMark tone={d.withdrawal ? "muted" : d.status === "given" ? "scrub" : "caution"}>
                {d.withdrawal ? "Withdrawn" : wardDoseStatusLabel[d.status]}
              </StatusMark>
              <Box component="span" sx={d.withdrawal ? { textDecoration: "line-through", color: "text.muted" } : undefined}>
                <DateTimeText iso={d.at} />
              </Box>
              <Box component="span" sx={{ color: "text.secondary" }}>
                <Person person={d.recorded_by} />
              </Box>
              {d.note && <span>{d.note}</span>}
              {d.withdrawal && (
                <Box component="span" sx={{ color: "text.muted" }}>
                  {wardDoseStatusLabel[d.status]} was a mistake: {d.withdrawal.reason}
                </Box>
              )}
              {onWithdraw && !d.withdrawal && d.recorded_by.id === userId && (
                <Button size="sm" variant="ghost" sx={{ ml: "auto" }} onClick={() => onWithdraw(d)} aria-label={`Withdraw this dose of ${name}`}>
                  Withdraw
                </Button>
              )}
            </Box>
          ))}
        </Box>
      )}
      {doses.length > RECENT && (
        <Button size="sm" variant="ghost" sx={{ ml: -1.25 }} onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? "Show the latest only" : `Show all ${doses.length} doses`}
        </Button>
      )}
    </article>
  );
}
