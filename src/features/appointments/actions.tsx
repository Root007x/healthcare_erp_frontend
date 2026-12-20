"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Appointment } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import {
  Button,
  ConfirmDialog,
  Menu,
  MenuItem,
  MenuSeparator,
  PatientIdentity,
  ReasonDialog,
  WithReason,
} from "@/components/ui";
import { formatTime, formatWeekdayDay } from "@/lib/time";
import { completeNeedsConfirm, type Permits } from "./permits";
import { planRowFocus, type AppointmentActions } from "./useAppointmentAction";
import Box from "@mui/material/Box";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";

/* ---------------------------------------------------------------- display */

export function describeWhen(a: Pick<Appointment, "queue_date" | "start_at" | "kind">): string {
  const day = formatWeekdayDay(a.queue_date);
  if (a.start_at) return `${day} at ${formatTime(a.start_at)}`;
  return `${day}, walk-in`;
}

export function PatientCell({ a, link = true }: { a: Appointment; link?: boolean }) {
  return (
    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
      {link ? (
        <Box
          component={Link}
          href={`/appointments/${a.id}`}
          sx={{ fontWeight: 500, "&:hover": { textDecoration: "underline" } }}
        >
          {a.patient.full_name}
        </Box>
      ) : (
        <Box component="span" sx={{ fontWeight: 500 }}>
          {a.patient.full_name}
        </Box>
      )}
      <Box component="span" sx={{ typography: "mono", color: "text.muted" }}>
        {a.patient.patient_number}
      </Box>
    </Box>
  );
}

/* ---------------------------------------------------------------- dialogs */

/** The confirmations a row action may need. */
export type AskKind = "cancel" | "no-show" | "complete";
export type Ask = (kind: AskKind, a: Appointment, from: HTMLElement | null) => void;

/**
 * The cancel, no-show and complete-visit confirmations, hoisted to the list so they
 * outlive the row they were opened from (the row goes away when the action works).
 * After a confirmed action, focus moves on to the next row's main action; "Go back"
 * returns it to where it was.
 */
export function useAppointmentDialogs(actions: AppointmentActions) {
  const { run, afterRefresh } = actions;
  const [asking, setAsking] = useState<{ kind: AskKind; a: Appointment; from: HTMLElement | null } | null>(null);
  const plan = useRef<(() => void) | null>(null);
  const restore = useRef<(() => void) | null>(null);

  const ask = useCallback<Ask>((kind, a, from) => {
    plan.current = planRowFocus(from);
    setAsking({ kind, a, from });
  }, []);

  useEffect(() => {
    if (asking || !restore.current) return;
    const go = restore.current;
    restore.current = null;
    // The dialog returns focus to its opener as it closes; move it on after that, once the
    // lists show the change.
    setTimeout(() => void afterRefresh().then(go), 0);
  }, [asking, afterRefresh]);

  const close = (o: boolean) => {
    if (!o) setAsking(null);
  };
  const confirm = async (body?: Record<string, unknown>) => {
    if (!asking) return;
    const action = asking.kind;
    await run(asking.a, action, body);
    restore.current = plan.current;
  };
  const returnFocusTo = () => (asking?.from?.isConnected ? asking.from : null);
  const a = asking?.a;
  const who = a ? <PatientIdentity patient={a.patient} size="sm" copy={false} /> : undefined;

  const dialogs = (
    <>
      <ReasonDialog
        open={asking?.kind === "cancel"}
        onOpenChange={close}
        title={a ? `Cancel ${a.patient.full_name}'s appointment?` : "Cancel appointment"}
        description={who}
        consequence={
          a ? `${describeWhen(a)}, with ${a.doctor.full_name}. The time becomes free for others.` : undefined
        }
        label="Reason for cancelling"
        confirmLabel="Cancel appointment"
        returnFocusTo={returnFocusTo}
        onConfirm={(reason) => confirm({ reason })}
      />
      <ConfirmDialog
        open={asking?.kind === "no-show"}
        onOpenChange={close}
        tone="danger"
        title={a ? `Mark ${a.patient.full_name} as a no-show?` : "Mark as no-show?"}
        description={who}
        consequence={
          a ? (
            <p>
              {describeWhen(a)}, with {a.doctor.full_name}.{" "}
              {a.status === "scheduled" ? "The booked time is freed." : "They leave the queue."} This can&apos;t be
              undone.
              {a.status === "in_consultation" &&
                " Only possible while the doctor hasn't opened a consultation for them."}
            </p>
          ) : undefined
        }
        confirmLabel="Mark as no-show"
        returnFocusTo={returnFocusTo}
        onConfirm={() => confirm()}
      />
      <ConfirmDialog
        open={asking?.kind === "complete"}
        onOpenChange={close}
        title={
          a
            ? a.queue_number != null
              ? `Complete the visit for ${a.patient.full_name}, number ${a.queue_number}?`
              : `Complete the visit for ${a.patient.full_name}?`
            : "Complete the visit?"
        }
        description={who}
        consequence={
          a ? (
            <p>With {a.doctor.full_name}. They leave &ldquo;With the doctor&rdquo;. This can&apos;t be undone.</p>
          ) : undefined
        }
        confirmLabel="Complete visit"
        returnFocusTo={returnFocusTo}
        onConfirm={() => confirm()}
      />
    </>
  );

  return { ask, dialogs };
}

/**
 * "Complete visit": one step for the treating doctor, confirmed for anyone else. Pass the
 * pressed button so focus can move on afterwards.
 */
export function useCompleteVisit(actions: AppointmentActions, ask: Ask) {
  const { doctorId } = useAuth();
  return (a: Appointment, from: HTMLElement | null) => {
    if (completeNeedsConfirm(a, doctorId)) ask("complete", a, from);
    else actions.fire(a, "complete", from);
  };
}

/* ------------------------------------------------------------ row actions */

/**
 * Row actions for list screens: the one likely next step as a button, the rest in a
 * menu. Wrap the cell so its clicks don't reach a clickable row, and mark the row with
 * `data-appt-row={a.id}` so focus can move to the next row after an action.
 */
export function RowActions({
  appointment: a,
  permits: p,
  actions,
  ask,
  callBlockedReason,
}: {
  appointment: Appointment;
  permits: Permits;
  actions: AppointmentActions;
  ask: Ask;
  /** Why "Call in" can't be used now (someone else is with the doctor). */
  callBlockedReason?: string | null;
}) {
  const router = useRouter();
  const complete = useCompleteVisit(actions, ask);
  const moreRef = useRef<HTMLButtonElement>(null);
  const busy = actions.isBusy(a.id);
  const who = (
    <Box
      component="span"
      sx={{
        position: "absolute",
        width: "1px",
        height: "1px",
        p: 0,
        m: "-1px",
        overflow: "hidden",
        clip: "rect(0, 0, 0, 0)",
        whiteSpace: "nowrap",
        border: 0,
      }}
    >
      {" "}
      {a.patient.full_name}
    </Box>
  );

  let primary: ReactNode = null;
  if (p.checkIn.show) {
    primary = (
      <WithReason reason={p.checkIn.reason}>
        <Button
          size="sm"
          data-row-action=""
          disabled={!!p.checkIn.reason || busy}
          loading={actions.isBusy(a.id, "check-in")}
          onClick={(e) => actions.fire(a, "check-in", e.currentTarget)}
        >
          Check in{who}
        </Button>
      </WithReason>
    );
  } else if (p.call.show) {
    const reason = p.call.reason ?? callBlockedReason ?? undefined;
    primary = (
      <WithReason reason={reason}>
        <Button
          size="sm"
          data-row-action=""
          disabled={!!reason || busy}
          loading={actions.isBusy(a.id, "call")}
          onClick={(e) => actions.fire(a, "call", e.currentTarget)}
        >
          Call in{who}
        </Button>
      </WithReason>
    );
  } else if (p.complete.show) {
    primary = (
      <Button
        size="sm"
        data-row-action=""
        disabled={busy}
        loading={actions.isBusy(a.id, "complete")}
        onClick={(e) => complete(a, e.currentTarget)}
      >
        Complete visit{who}
      </Button>
    );
  }

  const hasMenuActions =
    p.reschedule.show || p.noShow.show || p.cancel.show || p.priority.show || p.backToWaiting.show;

  return (
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 0.75 }}>
      {primary}
      <Menu
        trigger={
          <Button
            ref={moreRef}
            size="sm"
            variant="ghost"
            aria-label={`More actions for ${a.patient.full_name}`}
            disabled={busy}
          >
            <MoreHorizRounded sx={{ fontSize: 16 }} aria-hidden />
          </Button>
        }
      >
        <MenuItem onSelect={() => router.push(`/appointments/${a.id}`)}>Open appointment</MenuItem>
        {hasMenuActions && <MenuSeparator />}
        {p.priority.show && (
          <MenuItem onSelect={() => void actions.setUrgent(a, !a.urgent || !!a.stepped_out_at)}>
            {!a.urgent ? "Mark urgent" : a.stepped_out_at ? "Back now: call in first" : "Back to normal order"}
          </MenuItem>
        )}
        {p.backToWaiting.show && (
          <MenuItem onSelect={() => actions.fire(a, "back-to-waiting", moreRef.current)}>
            <MenuText label="Not here: back to waiting" reason="Everyone else waiting is called first." />
          </MenuItem>
        )}
        {p.reschedule.show && (
          <MenuItem
            disabled={!!p.reschedule.reason}
            onSelect={() => router.push(`/appointments/new?reschedule=${a.id}`)}
          >
            <MenuText label="Reschedule" reason={p.reschedule.reason} />
          </MenuItem>
        )}
        {p.noShow.show && (
          <MenuItem disabled={!!p.noShow.reason} onSelect={() => ask("no-show", a, moreRef.current)}>
            <MenuText label="Mark as no-show" reason={p.noShow.reason} />
          </MenuItem>
        )}
        {p.cancel.show && (
          <MenuItem danger onSelect={() => ask("cancel", a, moreRef.current)}>
            Cancel appointment
          </MenuItem>
        )}
      </Menu>
    </Box>
  );
}

function MenuText({ label, reason }: { label: string; reason?: string }) {
  return (
    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
      <span>{label}</span>
      {reason && (
        <Box
          component="span"
          sx={{ maxWidth: "240px", fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
        >
          {reason}
        </Box>
      )}
    </Box>
  );
}
