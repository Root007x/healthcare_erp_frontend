"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { cashShiftKeys } from "@/api/cashShifts";
import { useDoctors } from "@/api/lookups";
import { fetchAllPages } from "@/api/paging";
import type { DoctorEarnings, DoctorPayout, DoctorPayoutSummary, Page, Service } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";

export const payoutKeys = {
  all: ["doctor-payouts"] as const,
  earnings: (doctorId: string) => ["doctor-payouts", "earnings", doctorId] as const,
  list: (doctorId: string, offset: number) => ["doctor-payouts", "list", doctorId, offset] as const,
  detail: (id: string) => ["doctor-payouts", "detail", id] as const,
};

export const PAYOUTS_PAGE = 20;

/** Earned shares change with every payment at the desk, so they are read afresh each time. */
export function useEarnings(doctorId: string) {
  return useQuery({
    queryKey: payoutKeys.earnings(doctorId),
    queryFn: ({ signal }) => api.get<DoctorEarnings>(`/doctors/${doctorId}/earnings`, undefined, signal),
    staleTime: 0,
  });
}

export function usePayouts(doctorId: string, offset: number) {
  return useQuery({
    queryKey: payoutKeys.list(doctorId, offset),
    queryFn: ({ signal }) =>
      api.get<Page<DoctorPayoutSummary>>(`/doctors/${doctorId}/payouts`, { offset, limit: PAYOUTS_PAGE }, signal),
    placeholderData: (prev) => prev,
  });
}

export function usePayout(id: string) {
  return useQuery({
    queryKey: payoutKeys.detail(id),
    queryFn: ({ signal }) => api.get<DoctorPayout>(`/doctor-payouts/${id}`, undefined, signal),
  });
}

/** After a payout, sent or lost: the earnings, the history and the payer's drawer. */
export function invalidatePayouts(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: payoutKeys.all });
  void qc.invalidateQueries({ queryKey: cashShiftKeys.all });
}

export interface PayoutDoctor {
  id: string;
  full_name: string;
  /** Their own services on the price list (none when only the directory could be read). */
  services: Service[];
}

/**
 * Doctors to choose from. The directory (`GET /doctors`) needs `staff:read`, which an
 * accountant doesn't have, and leaves out deactivated doctors, who can still be paid. The
 * price list names every doctor with a service of their own, so the two are merged.
 */
export function usePayoutDoctors() {
  const { can } = useAuth();
  const directory = useDoctors();
  const services = useQuery({
    queryKey: ["services", "doctors-own"],
    queryFn: async ({ signal }) =>
      (await fetchAllPages<Service>("/services", { include_inactive: true }, signal)).filter((s) => s.doctor),
    enabled: can("services:read"),
  });

  const byId = new Map<string, PayoutDoctor>();
  for (const d of directory.data ?? []) byId.set(d.id, { id: d.id, full_name: d.full_name, services: [] });
  for (const s of services.data ?? []) {
    const d = byId.get(s.doctor!.id) ?? { id: s.doctor!.id, full_name: s.doctor!.full_name, services: [] };
    d.services.push(s);
    byId.set(d.id, d);
  }
  return {
    doctors: [...byId.values()].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    canList: can("staff:read") || can("services:read"),
    readsServices: can("services:read"),
    loading: (can("staff:read") && directory.isPending) || (can("services:read") && services.isPending),
    error: directory.error ?? services.error,
    refetch: () => {
      if (can("staff:read")) void directory.refetch();
      if (can("services:read")) void services.refetch();
    },
  };
}
