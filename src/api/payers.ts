"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "./client";
import { fetchAllPages } from "./paging";
import type { Claim, Page, Payer, PayerDuesReport, PayerPayment, PayerPaymentSummary, Policy } from "./types";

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
  payments: (payerId: string, f: object) => ["payers", "payments", payerId, f] as const,
  payment: (id: string) => ["payers", "payment", id] as const,
};

export const claimKeys = {
  all: ["claims"] as const,
  list: (f: object) => ["claims", "list", f] as const,
  open: (payerId: string) => ["claims", "open", payerId] as const,
  detail: (id: string) => ["claims", "detail", id] as const,
};

/** Any money on an invoice can change what a payer still owes, and the other way round. */
export function invalidateClaims(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: claimKeys.all });
  void qc.invalidateQueries({ queryKey: ["payers", "payments"] });
  void qc.invalidateQueries({ queryKey: ["payers", "payment"] });
}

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

/** Every payer, retired ones too: old claims are filtered by them. */
export function useAllPayers() {
  return useQuery({
    queryKey: [...payerKeys.active, "and-inactive"],
    queryFn: ({ signal }) => fetchAllPages<Payer>("/payers", { include_inactive: true }, signal),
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

/* ------------------------------------------------------------------ claims */

export interface ClaimFilters {
  payer_id?: string;
  open_only?: boolean;
  self_approved_only?: boolean;
  claimed_from?: string;
  claimed_to?: string;
  offset: number;
  limit: number;
}

export function useClaims(f: ClaimFilters, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: claimKeys.list(f),
    queryFn: ({ signal }) =>
      api.get<Page<Claim>>(
        "/claims",
        { ...f, payer_id: f.payer_id || undefined, open_only: f.open_only || undefined, self_approved_only: f.self_approved_only || undefined },
        signal,
      ),
    enabled: opts.enabled ?? true,
    placeholderData: (prev) => prev,
  });
}

/** Everything a payer still owes on, to tick off against its payment. */
export function useOpenClaims(payerId: string) {
  return useQuery({
    queryKey: claimKeys.open(payerId),
    queryFn: ({ signal }) => fetchAllPages<Claim>("/claims", { payer_id: payerId, open_only: true }, signal),
  });
}

export function useClaim(id: string) {
  return useQuery({
    queryKey: claimKeys.detail(id),
    queryFn: ({ signal }) => api.get<Claim>(`/claims/${id}`, undefined, signal),
  });
}

export function usePayerPayments(payerId: string, f: { offset: number; limit: number }) {
  return useQuery({
    queryKey: payerKeys.payments(payerId, f),
    queryFn: ({ signal }) => api.get<Page<PayerPaymentSummary>>(`/payers/${payerId}/payments`, f, signal),
    placeholderData: (prev) => prev,
  });
}

/** One payment with the claims it settled. */
export function usePayerPayment(id: string) {
  return useQuery({
    queryKey: payerKeys.payment(id),
    queryFn: ({ signal }) => api.get<PayerPayment>(`/payer-payments/${id}`, undefined, signal),
  });
}

/** What insurers and companies owe as of today, largest first (guide 3.11). */
export function usePayerDues() {
  return useQuery({
    queryKey: ["reports", "payer-dues"],
    queryFn: ({ signal }) => api.get<PayerDuesReport>("/reports/payer-dues", undefined, signal),
  });
}
