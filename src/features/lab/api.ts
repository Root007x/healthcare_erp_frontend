"use client";

import { keepPreviousData, useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { fetchAllPages } from "@/api/paging";
import { invalidateOverview } from "@/api/patientChart";
import type { AbnormalResult, LabItemStatus, LabOrder, LabPriority, LabResultVersion, LabTest, Page, Service } from "@/api/types";
import { pollEvery } from "@/lib/polling";

/**
 * The laboratory (guide 3.0, 3.17). Every read of an order or result is audited, so
 * orders aren't refetched on focus; the worklist polls gently because samples and
 * results arrive while it is open.
 */
export const labKeys = {
  all: ["lab"] as const,
  tests: (inactive: boolean) => ["lab", "tests", inactive] as const,
  services: ["lab", "services"] as const,
  patient: (patientId: string) => ["lab", "patient", patientId] as const,
  order: (orderId: string) => ["lab", "order", orderId] as const,
  history: (orderId: string, itemId: string) => ["lab", "history", orderId, itemId] as const,
  worklist: (filters: WorklistFilters) => ["lab", "worklist", filters] as const,
  abnormal: (doctorId: string | null, acknowledged: boolean) => ["lab", "abnormal", doctorId, acknowledged] as const,
};

/** The catalogue by name (a few dozen tests); inactive ones only when asked. */
export function useLabTests(includeInactive: boolean, enabled = true) {
  return useQuery({
    queryKey: labKeys.tests(includeInactive),
    queryFn: ({ signal }) => fetchAllPages<LabTest>("/lab-tests", { include_inactive: includeInactive || undefined }, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/** Active laboratory services on the price list: what a test can be billed at (`services:read`). */
export function useLabServices(enabled: boolean) {
  return useQuery({
    queryKey: labKeys.services,
    queryFn: ({ signal }) => fetchAllPages<Service>("/services", { category: "laboratory" }, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function usePatientLabOrders(patientId: string, enabled = true) {
  return useQuery({
    queryKey: labKeys.patient(patientId),
    queryFn: ({ signal }) => fetchAllPages<LabOrder>(`/patients/${patientId}/lab-orders`, {}, signal),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useLabOrder(orderId: string) {
  return useQuery({
    queryKey: labKeys.order(orderId),
    queryFn: ({ signal }) => api.get<LabOrder>(`/lab-orders/${orderId}`, undefined, signal),
    refetchOnWindowFocus: false,
  });
}

/** Every version of one test's results (the lab: all; clinicians: the verified). */
export function useResultHistory(orderId: string, itemId: string, enabled: boolean) {
  return useQuery({
    queryKey: labKeys.history(orderId, itemId),
    queryFn: ({ signal }) => api.get<LabResultVersion[]>(`/lab-orders/${orderId}/items/${itemId}/results`, undefined, signal),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export interface WorklistFilters {
  status: LabItemStatus[];
  priority: LabPriority | "";
  offset: number;
}

export function useLabWorklist(filters: WorklistFilters) {
  return useQuery({
    queryKey: labKeys.worklist(filters),
    queryFn: ({ signal }) =>
      api.get<Page<LabOrder>>(
        "/lab-orders",
        { status: filters.status.length ? filters.status : undefined, priority: filters.priority || undefined, offset: filters.offset, limit: 50 },
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: pollEvery(60_000),
    refetchOnWindowFocus: false,
  });
}

/** A doctor's abnormal results: their own (no `doctorId`) or a colleague's. */
export function useAbnormalResults(doctorId: string | null, includeAcknowledged: boolean, enabled = true) {
  return useQuery({
    queryKey: labKeys.abnormal(doctorId, includeAcknowledged),
    queryFn: ({ signal }) =>
      fetchAllPages<AbnormalResult>(
        "/lab-results/abnormal",
        { doctor_id: doctorId ?? undefined, include_acknowledged: includeAcknowledged || undefined },
        signal,
      ),
    enabled,
    refetchInterval: pollEvery(120_000),
    refetchOnWindowFocus: false,
  });
}

/** After any change to an order: its lists, the worklist, and the patient's overview. */
export function invalidateLab(qc: QueryClient, patientId?: string) {
  if (patientId) void invalidateOverview(qc, patientId);
  return qc.invalidateQueries({ queryKey: labKeys.all });
}

/** After a catalogue change: tests only. */
export function invalidateLabTests(qc: QueryClient) {
  return qc.invalidateQueries({ queryKey: ["lab", "tests"] });
}
