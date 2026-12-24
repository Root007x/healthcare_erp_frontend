"use client";

import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "./client";
import { fetchAllPages } from "./paging";
import type { Page, Payer, Policy } from "./types";

/**
 * Insurers, companies and patients' policies (guide 3.9): one cache for the register, the
 * patient's chart and the invoice that bills them.
 */
export const payerKeys = {
  all: ["payers"] as const,
  list: (f: object) => ["payers", "list", f] as const,
  active: ["payers", "active"] as const,
  detail: (id: string) => ["payers", "detail", id] as const,
  policies: (patientId: string) => ["payers", "policies", patientId] as const,
};

export interface PayerFilters {
  search: string;
  includeInactive: boolean;
  offset: number;
  limit: number;
}

export function usePayers(f: PayerFilters) {
  return useQuery({
    queryKey: payerKeys.list(f),
    queryFn: ({ signal }) =>
      api.get<Page<Payer>>(
        "/payers",
        { search: f.search || undefined, include_inactive: f.includeInactive || undefined, offset: f.offset, limit: f.limit },
        signal,
      ),
    placeholderData: (prev) => prev,
  });
}

/** Every active payer, for pickers. */
export function useActivePayers() {
  return useQuery({
    queryKey: payerKeys.active,
    queryFn: ({ signal }) => fetchAllPages<Payer>("/payers", {}, signal),
  });
}

export function usePayer(id: string) {
  return useQuery({
    queryKey: payerKeys.detail(id),
    queryFn: ({ signal }) => api.get<Payer>(`/payers/${id}`, undefined, signal),
  });
}

/** Every policy of a patient, newest first, expired and inactive ones included. */
export function usePolicies(patientId: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: payerKeys.policies(patientId ?? ""),
    queryFn: ({ signal }) => api.get<Policy[]>(`/patients/${patientId}/policies`, undefined, signal),
    enabled: !!patientId && can("payers:read"),
  });
}

/** Whether a policy covers a hospital day. */
export const coversDay = (p: Policy, day: string) =>
  (!p.valid_from || p.valid_from <= day) && (!p.valid_until || day <= p.valid_until);
