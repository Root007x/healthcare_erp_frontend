"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { AuditEvent, Page, PatientMatch } from "@/api/types";

export interface AuditFilters {
  actor_id: string;
  patient_id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  occurred_from: string;
  occurred_to: string;
}

export const auditKeys = {
  all: ["audit"] as const,
  events: (filters: AuditFilters, offset: number, limit: number) => ["audit", "events", { ...filters, offset, limit }] as const,
  patientSearch: (q: string) => ["audit", "patient-search", q] as const,
};

/**
 * GET /audit-events, newest first. Every request is itself recorded (`audit.searched`),
 * so this never refetches on focus and keeps results for a minute.
 */
export function useAuditEvents(filters: AuditFilters, offset: number, limit: number, enabled = true) {
  return useQuery({
    queryKey: auditKeys.events(filters, offset, limit),
    queryFn: ({ signal }) =>
      api.get<Page<AuditEvent>>("/audit-events", { ...filters, offset, limit }, signal),
    enabled,
    placeholderData: (prev) => prev,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function usePatientMatches(search: string) {
  return useQuery({
    queryKey: auditKeys.patientSearch(search),
    queryFn: ({ signal }) => api.get<Page<PatientMatch>>("/patients", { search, limit: 8 }, signal),
    enabled: search.length >= 2,
    staleTime: 30_000,
  });
}
