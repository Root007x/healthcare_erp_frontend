"use client";

import { keepPreviousData, useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { invalidateOverview } from "@/api/patientChart";
import type { Page, VitalSigns } from "@/api/types";

export const vitalsKeys = {
  all: ["vitals"] as const,
  of: (patientId: string) => ["vitals", patientId] as const,
  page: (patientId: string, withdrawn: boolean, offset: number, limit: number) =>
    ["vitals", patientId, { withdrawn, offset, limit }] as const,
};

/** Newest measurement first; withdrawn readings only when asked. Every read is audited. */
export function useVitals(patientId: string, withdrawn: boolean, offset: number, limit: number) {
  return useQuery({
    queryKey: vitalsKeys.page(patientId, withdrawn, offset, limit),
    queryFn: ({ signal }) =>
      api.get<Page<VitalSigns>>(
        `/patients/${patientId}/vitals`,
        { include_entered_in_error: withdrawn || undefined, offset, limit },
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });
}

export function invalidateVitals(qc: QueryClient, patientId: string) {
  void invalidateOverview(qc, patientId);
  return qc.invalidateQueries({ queryKey: vitalsKeys.of(patientId) });
}
