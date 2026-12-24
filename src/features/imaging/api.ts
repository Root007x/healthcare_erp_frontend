"use client";

import { keepPreviousData, useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { fetchAllPages } from "@/api/paging";
import { invalidateOverview } from "@/api/patientChart";
import type {
  ImagingExam,
  ImagingItemStatus,
  ImagingModality,
  ImagingOrder,
  ImagingPriority,
  ImagingReportVersion,
  Page,
  Service,
  UrgentFinding,
} from "@/api/types";
import { pollEvery } from "@/lib/polling";

/**
 * Imaging (guide 3.16). Every read of an order or report is audited, so orders aren't
 * refetched on focus; the worklist polls gently because exams and reports arrive while
 * it is open.
 */
export const imagingKeys = {
  all: ["imaging"] as const,
  exams: (inactive: boolean) => ["imaging", "exams", inactive] as const,
  services: ["imaging", "services"] as const,
  patient: (patientId: string) => ["imaging", "patient", patientId] as const,
  order: (orderId: string) => ["imaging", "order", orderId] as const,
  history: (orderId: string, itemId: string) => ["imaging", "history", orderId, itemId] as const,
  worklist: (filters: ImagingWorklistFilters) => ["imaging", "worklist", filters] as const,
  urgent: (doctorId: string | null, acknowledged: boolean) => ["imaging", "urgent", doctorId, acknowledged] as const,
};

/** The catalogue by name; inactive exams only when asked. */
export function useImagingExams(includeInactive: boolean, enabled = true) {
  return useQuery({
    queryKey: imagingKeys.exams(includeInactive),
    queryFn: ({ signal }) => fetchAllPages<ImagingExam>("/imaging-exams", { include_inactive: includeInactive || undefined }, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/** Active imaging services on the price list: what an exam can be billed at (`services:read`). */
export function useImagingServices(enabled: boolean) {
  return useQuery({
    queryKey: imagingKeys.services,
    queryFn: ({ signal }) => fetchAllPages<Service>("/services", { category: "imaging" }, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function usePatientImagingOrders(patientId: string, enabled = true) {
  return useQuery({
    queryKey: imagingKeys.patient(patientId),
    queryFn: ({ signal }) => fetchAllPages<ImagingOrder>(`/patients/${patientId}/imaging-orders`, {}, signal),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useImagingOrder(orderId: string) {
  return useQuery({
    queryKey: imagingKeys.order(orderId),
    queryFn: ({ signal }) => api.get<ImagingOrder>(`/imaging-orders/${orderId}`, undefined, signal),
    refetchOnWindowFocus: false,
  });
}

/** Every version of one exam's report (imaging staff: all; clinicians: the signed). */
export function useReportHistory(orderId: string, itemId: string, enabled: boolean) {
  return useQuery({
    queryKey: imagingKeys.history(orderId, itemId),
    queryFn: ({ signal }) => api.get<ImagingReportVersion[]>(`/imaging-orders/${orderId}/items/${itemId}/reports`, undefined, signal),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export interface ImagingWorklistFilters {
  status: ImagingItemStatus[];
  modality: ImagingModality | "";
  priority: ImagingPriority | "";
  offset: number;
}

export function useImagingWorklist(filters: ImagingWorklistFilters) {
  return useQuery({
    queryKey: imagingKeys.worklist(filters),
    queryFn: ({ signal }) =>
      api.get<Page<ImagingOrder>>(
        "/imaging-orders",
        {
          status: filters.status.length ? filters.status : undefined,
          modality: filters.modality || undefined,
          priority: filters.priority || undefined,
          offset: filters.offset,
          limit: 50,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: pollEvery(60_000),
    refetchOnWindowFocus: false,
  });
}

/** A doctor's urgent findings: their own (no `doctorId`) or a colleague's. */
export function useUrgentFindings(doctorId: string | null, includeAcknowledged: boolean, enabled = true) {
  return useQuery({
    queryKey: imagingKeys.urgent(doctorId, includeAcknowledged),
    queryFn: ({ signal }) =>
      fetchAllPages<UrgentFinding>(
        "/imaging-reports/urgent",
        { doctor_id: doctorId ?? undefined, include_acknowledged: includeAcknowledged || undefined },
        signal,
      ),
    enabled,
    refetchInterval: pollEvery(120_000),
    refetchOnWindowFocus: false,
  });
}

/** After any change to an order: its lists, the worklist, and the patient's overview. */
export function invalidateImaging(qc: QueryClient, patientId?: string) {
  if (patientId) void invalidateOverview(qc, patientId);
  return qc.invalidateQueries({ queryKey: imagingKeys.all });
}

/** After a catalogue change: exams only. */
export function invalidateImagingExams(qc: QueryClient) {
  return qc.invalidateQueries({ queryKey: ["imaging", "exams"] });
}
