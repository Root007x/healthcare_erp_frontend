"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { invalidateOverview } from "@/api/patientChart";
import type { Consent } from "@/api/types";

/** A patient's consents and refusals (guide 3.2), latest signed first. Every read is audited. */
export const consentKeys = {
  all: ["consents"] as const,
  list: (patientId: string, mistaken: boolean) => ["consents", patientId, mistaken] as const,
};

export function useConsents(patientId: string, mistaken: boolean) {
  return useQuery({
    queryKey: consentKeys.list(patientId, mistaken),
    queryFn: ({ signal }) =>
      api.get<Consent[]>(`/patients/${patientId}/consents`, { include_entered_in_error: mistaken || undefined }, signal),
    refetchOnWindowFocus: false,
  });
}

/** After a consent is recorded or withdrawn: the list and the overview's "on file". */
export function invalidateConsents(qc: QueryClient, patientId: string) {
  void invalidateOverview(qc, patientId);
  return qc.invalidateQueries({ queryKey: ["consents", patientId] });
}
