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
  open: (today: string) => ["follow-ups", "open", today] as const,
};

export const referralKeys = {
  all: ["referrals"] as const,
  list: (filters: ReferralFilters) => ["referrals", "list", filters] as const,
  pending: (today: string) => ["referrals", "pending", today] as const,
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

/**
 * Open follow-ups (due or missed) dated from 60 days back to 30 ahead, the widest the
 * list allows (92 days), for "Is this the follow-up of ...?" when booking. The list
 * has no patient filter, so screens pick the patient's own out of it.
 */
export function useOpenFollowUps(today: string, enabled = true) {
  return useQuery({
    queryKey: followUpKeys.open(today),
    queryFn: async ({ signal }) => {
      const rows = await fetchAllPages<FollowUp>(
        "/follow-ups",
        { date_from: addDays(today, -60), date_to: addDays(today, 30) },
        signal,
      );
      return rows.filter((f) => f.state === "due" || f.state === "missed");
    },
    enabled,
    staleTime: 30_000,
  });
}

/** Referrals not yet booked, made in the last 91 days: offered when booking. */
export function usePendingReferrals(today: string, enabled = true) {
  return useQuery({
    queryKey: referralKeys.pending(today),
    queryFn: ({ signal }) =>
      fetchAllPages<ReferralListed>("/referrals", { date_from: addDays(today, -91), date_to: today, state: "pending" }, signal),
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
