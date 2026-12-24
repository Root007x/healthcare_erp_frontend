"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { fetchAllPages } from "./paging";
import type { FollowUp, FollowUpState, Page, Referral, ReferralListed, ReferralState } from "./types";
import { addDays } from "@/lib/time";

/**
 * One cache for follow-ups and referrals (guide 3.3, 3.6), shared by the front desk
 * (worklists, booking), the consultation editor and the patient chart. A visit booked
 * for one changes its state, so `invalidateFrontDesk` also clears these.
 */
export const followUpKeys = {
  all: ["follow-ups"] as const,
  list: (filters: FollowUpFilters) => ["follow-ups", "list", filters] as const,
  open: (today: string, on: string | null) => ["follow-ups", "open", today, on] as const,
};

export const referralKeys = {
  all: ["referrals"] as const,
  list: (filters: ReferralFilters) => ["referrals", "list", filters] as const,
  pending: (today: string, on: string | null) => ["referrals", "pending", today, on] as const,
  detail: (id: string) => ["referrals", "detail", id] as const,
  byPatient: (patientId: string) => ["referrals", "by-patient", patientId] as const,
};

export type FollowUpFilters = {
  date_from?: string;
  date_to?: string;
  doctor_id?: string;
  state?: FollowUpState;
  offset?: number;
  limit?: number;
};

export type ReferralFilters = {
  date_from?: string;
  date_to?: string;
  to_doctor_id?: string;
  to_department_id?: string;
  state?: ReferralState;
  offset?: number;
  limit?: number;
};

function clean<T extends object>(filters: T): T {
  return Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== null && v !== "")) as T;
}

/** `GET /follow-ups` (`appointments:read`). Never carries the instructions. */
export function useFollowUps(filters: FollowUpFilters, enabled = true) {
  const f = clean(filters);
  return useQuery({
    queryKey: followUpKeys.list(f),
    queryFn: ({ signal }) => api.get<Page<FollowUp>>("/follow-ups", f, signal),
    placeholderData: (prev) => prev,
    enabled,
  });
}

/** `GET /referrals` (`appointments:read`): the worklist, never the reason. */
export function useReferrals(filters: ReferralFilters, enabled = true) {
  const f = clean(filters);
  return useQuery({
    queryKey: referralKeys.list(f),
    queryFn: ({ signal }) => api.get<Page<ReferralListed>>("/referrals", f, signal),
    placeholderData: (prev) => prev,
    enabled,
  });
}

/** Neither list may span more than 92 days, both ends included. */
const SPAN = 91;

/**
 * Open follow-ups (due or missed) for "Is this the follow-up of ...?" when booking: three
 * months back and three ahead, further than anyone can book. `on` is the date of the
 * follow-up a link names, read as well when it lies outside. The list has no patient
 * filter, so screens pick the patient's own out of it.
 */
export function useOpenFollowUps(today: string, on: string | null, enabled = true) {
  const from = addDays(today, -SPAN);
  const to = addDays(today, 1 + SPAN);
  const extra = on && (on < from || on > to) ? on : null;
  return useQuery({
    queryKey: followUpKeys.open(today, extra),
    queryFn: async ({ signal }) => {
      const read = (date_from: string, date_to: string) => fetchAllPages<FollowUp>("/follow-ups", { date_from, date_to }, signal);
      const rows = await Promise.all([
        read(from, today),
        read(addDays(today, 1), to),
        ...(extra ? [read(extra, extra)] : []),
      ]);
      return rows.flat().filter((f) => f.state === "due" || f.state === "missed");
    },
    enabled,
    staleTime: 30_000,
  });
}

/** Referrals not yet booked, made in the last three months or on the day a link names (`on`). */
export function usePendingReferrals(today: string, on: string | null, enabled = true) {
  const from = addDays(today, -SPAN);
  const extra = on && on < from ? on : null;
  return useQuery({
    queryKey: referralKeys.pending(today, extra),
    queryFn: async ({ signal }) => {
      const read = (date_from: string, date_to: string) =>
        fetchAllPages<ReferralListed>("/referrals", { date_from, date_to, state: "pending" }, signal);
      return (await Promise.all([read(from, today), ...(extra ? [read(extra, extra)] : [])])).flat();
    },
    enabled,
    staleTime: 30_000,
  });
}

/** The referral in full, with its reason (`consultations:read`; audited, so not refetched on focus). */
export function useReferral(id: string | null | undefined) {
  return useQuery({
    queryKey: referralKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.get<Referral>(`/referrals/${id}`, undefined, signal),
    enabled: !!id,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

/** `GET /patients/{id}/referrals` (`consultations:read`, newest first, audited). */
export function usePatientReferrals(patientId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: referralKeys.byPatient(patientId ?? ""),
    queryFn: ({ signal }) => api.get<Referral[]>(`/patients/${patientId}/referrals`, undefined, signal),
    enabled: enabled && !!patientId,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function invalidateReferrals(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: referralKeys.all }),
    qc.invalidateQueries({ queryKey: followUpKeys.all }),
  ]);
}
