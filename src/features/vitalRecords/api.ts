"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { invalidateOverview } from "@/api/patientChart";
import type { BirthRecord, DeathRecord } from "@/api/types";

/** Births (on the mother's chart) and deaths (guide 3.2), cancelled ones included. Audited. */
export const vitalRecordKeys = {
  births: (patientId: string) => ["vital-records", "births", patientId] as const,
  deaths: (patientId: string) => ["vital-records", "deaths", patientId] as const,
};

export function useBirths(patientId: string, enabled = true) {
  return useQuery({
    queryKey: vitalRecordKeys.births(patientId),
    queryFn: ({ signal }) => api.get<BirthRecord[]>(`/patients/${patientId}/births`, undefined, signal),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useDeaths(patientId: string) {
  return useQuery({
    queryKey: vitalRecordKeys.deaths(patientId),
    queryFn: ({ signal }) => api.get<DeathRecord[]>(`/patients/${patientId}/deaths`, undefined, signal),
    refetchOnWindowFocus: false,
  });
}

/** After a record or cancellation: the lists, and the overview (its `death` drives the chart's banner). */
export function invalidateVitalRecords(qc: QueryClient, patientId: string) {
  void invalidateOverview(qc, patientId);
  return qc.invalidateQueries({ queryKey: ["vital-records"] });
}
