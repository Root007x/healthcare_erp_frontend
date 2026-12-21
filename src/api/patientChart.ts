"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { PatientOverview } from "./types";

/**
 * The chart's first screen, `GET /patients/{id}/overview` (guide 3.2): one call for the
 * patient at a glance, each section only for readers who may see it. Every view is
 * audited, so it is read when the chart opens rather than on focus. Writes that change
 * a section (vital signs, vaccinations, consents, a death) invalidate it.
 */
export const overviewKeys = {
  all: ["patient-overview"] as const,
  of: (patientId: string) => ["patient-overview", patientId] as const,
};

export function usePatientOverview(patientId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: overviewKeys.of(patientId ?? ""),
    queryFn: ({ signal }) => api.get<PatientOverview>(`/patients/${patientId}/overview`, undefined, signal),
    enabled: enabled && !!patientId,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
}

export function invalidateOverview(qc: QueryClient, patientId?: string) {
  return qc.invalidateQueries({ queryKey: patientId ? overviewKeys.of(patientId) : overviewKeys.all });
}
