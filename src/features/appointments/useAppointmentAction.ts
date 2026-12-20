"use client";

import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Appointment, AppointmentStatus } from "@/api/types";
import { apiErrorToast } from "@/components/ui";
import { invalidateFrontDesk } from "./api";

export type AppointmentAction = "check-in" | "call" | "complete" | "no-show" | "cancel" | "back-to-waiting";

const OUTCOME: Record<AppointmentAction, AppointmentStatus> = {
  "check-in": "checked_in",
  call: "in_consultation",
  complete: "completed",
  "no-show": "no_show",
  cancel: "cancelled",
  "back-to-waiting": "checked_in",
};

export function successMessage(action: AppointmentAction, a: Appointment): string {
  const who = a.patient.full_name;
  switch (action) {
    case "check-in":
      return a.queue_number != null ? `${who} checked in. Queue number ${a.queue_number}` : `${who} checked in`;
    case "call":
      return a.queue_number != null ? `Called in number ${a.queue_number}, ${who}` : `Called in ${who}`;
    case "complete":
      return `Visit completed for ${who}`;
    case "no-show":
      return `${who} marked as no-show`;
    case "cancel":
      return `Appointment for ${who} cancelled`;
    case "back-to-waiting":
      return `${who} is waiting again. Everyone else is called first.`;
  }
}

/**
 * After a lost response, a repeated check-in/call/complete/no-show/cancel gets "already
 * ..." (guide 9.3). Reload the appointment: if it reached the intended state, it worked.
 */
async function reconcile(id: string, action: AppointmentAction, err: unknown): Promise<Appointment | null> {
  if (!isApiError(err)) return null;
  const worth = err.networkError || ((err.status === 400 || err.status === 409) && /already/i.test(err.detail));
  if (!worth) return null;
  try {
    const fresh = await api.get<Appointment>(`/appointments/${id}`);
    return fresh.status === OUTCOME[action] ? fresh : null;
  } catch {
    return null;
  }
}

export type RunAction = (
  a: Pick<Appointment, "id">,
  action: AppointmentAction,
  body?: Record<string, unknown>,
) => Promise<Appointment>;

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

/**
 * Plans where keyboard focus goes once a row action has worked and the list has
 * refreshed: the next row's main action (`data-row-action` inside `data-appt-row`), else
 * the previous row's, else the section's heading, else the page heading. Call it when the
 * action starts (the row is still there); run what it returns afterwards.
 */
export function planRowFocus(from: Element | null | undefined): () => void {
  const row = from?.closest<HTMLElement>("[data-appt-row]") ?? null;
  const container = row?.parentElement ?? null;
  const ids = container
    ? Array.from(container.children)
        .map((el) => (el as HTMLElement).dataset.apptRow)
        .filter((id): id is string => !!id)
    : [];
  const own = row?.dataset.apptRow;
  const at = own ? ids.indexOf(own) : -1;
  const order = at >= 0 ? [...ids.slice(at + 1), ...ids.slice(0, at).reverse()] : [];
  const section = (row ?? from)?.closest("section") ?? null;

  return () => {
    const scope: ParentNode = container?.isConnected ? container : document;
    for (const id of order) {
      const el = scope.querySelector<HTMLElement>(`[data-appt-row="${CSS.escape(id)}"] [data-row-action]`);
      if (el) {
        el.focus();
        return;
      }
    }
    const heading =
      (section?.isConnected ? section.querySelector<HTMLElement>("h2") : null) ??
      document.querySelector<HTMLElement>("main h1");
    if (heading) {
      if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
      heading.focus();
    }
  };
}

/**
 * Runs appointment actions: one request per button press, the button busy meanwhile,
 * success toasts, "already" reconciliation and a refetch of everything affected.
 * `run` rejects with the API error (for dialogs); `fire` shows it as a toast and, on
 * success, moves focus on from the row it was pressed in (the button usually goes away).
 */
export function useAppointmentAction() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<Record<string, true>>({});
  const refresh = useRef<Promise<unknown>>(Promise.resolve());

  const mark = useCallback((key: string, on: boolean) => {
    setBusy((b) => {
      const next = { ...b };
      if (on) next[key] = true;
      else delete next[key];
      return next;
    });
  }, []);

  const refetchAll = useCallback(() => {
    // Refetch after every action, and after any 409 (guide 3.4).
    refresh.current = invalidateFrontDesk(qc);
  }, [qc]);

  /** Resolves once the lists have refetched after the last action and the screen shows it. */
  const afterRefresh = useCallback(async () => {
    await Promise.race([refresh.current, new Promise((r) => setTimeout(r, 4000))]);
    await nextFrame();
  }, []);

  const run = useCallback<RunAction>(
    async (a, action, body) => {
      const key = `${a.id}:${action}`;
      mark(key, true);
      try {
        const res = await api.post<Appointment>(`/appointments/${a.id}/${action}`, body);
        toast.success(successMessage(action, res), { duration: action === "check-in" ? 12_000 : undefined });
        return res;
      } catch (err) {
        const reconciled = await reconcile(a.id, action, err);
        if (reconciled) {
          toast.success(successMessage(action, reconciled), {
            duration: action === "check-in" ? 12_000 : undefined,
          });
          return reconciled;
        }
        throw err;
      } finally {
        mark(key, false);
        refetchAll();
      }
    },
    [mark, refetchAll],
  );

  const fire = useCallback(
    (a: Pick<Appointment, "id">, action: AppointmentAction, from?: HTMLElement | null) => {
      const restore = from ? planRowFocus(from) : null;
      run(a, action).then(
        async () => {
          if (!restore) return;
          await afterRefresh();
          restore();
        },
        (err) => {
          apiErrorToast(err);
          if (from?.isConnected) from.focus();
        },
      );
    },
    [run, afterRefresh],
  );

  /**
   * "Call next patient" (guide 3.4): the server picks urgent patients first, then the
   * lowest number, then those who weren't there when called. 404: nobody is waiting.
   */
  const callNext = useCallback(
    async (doctorId: string) => {
      const key = `${doctorId}:next`;
      mark(key, true);
      try {
        const a = await api.post<Appointment>(`/doctors/${doctorId}/queue/next`);
        toast.success(successMessage("call", a));
      } catch (err) {
        if (isApiError(err) && err.status === 404) toast(err.detail);
        else apiErrorToast(err);
      } finally {
        mark(key, false);
        refetchAll();
      }
    },
    [mark, refetchAll],
  );

  /**
   * Urgent or back to normal order (guide 3.4): `PUT /appointments/{id}/priority`.
   * Setting the same value again is harmless, so a lost response needs no check.
   */
  const setUrgent = useCallback(
    async (a: Pick<Appointment, "id" | "patient">, urgent: boolean) => {
      const key = `${a.id}:priority`;
      mark(key, true);
      try {
        await api.put<Appointment>(`/appointments/${a.id}/priority`, { urgent });
        toast.success(
          urgent
            ? `${a.patient.full_name} is urgent: called in before everyone else waiting`
            : `${a.patient.full_name} is back in normal order`,
        );
      } catch (err) {
        apiErrorToast(err);
      } finally {
        mark(key, false);
        refetchAll();
      }
    },
    [mark, refetchAll],
  );

  const isBusy = useCallback(
    (id: string, action?: AppointmentAction | "next" | "priority") =>
      action ? !!busy[`${id}:${action}`] : Object.keys(busy).some((k) => k.startsWith(`${id}:`)),
    [busy],
  );

  return { run, fire, callNext, setUrgent, isBusy, afterRefresh };
}

export type AppointmentActions = ReturnType<typeof useAppointmentAction>;
