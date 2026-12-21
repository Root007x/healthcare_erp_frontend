"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { fetchAllPages } from "@/api/paging";
import { invalidateOverview } from "@/api/patientChart";
import type { ImmunizationChart, Vaccine, VaccinationSchedule } from "@/api/types";

/**
 * Vaccinations (guide 3.2): a patient's chart (doses on record and each schedule's
 * forecast, audited) and the vaccine list and schedules the admin keeps.
 */
export const vaccinationKeys = {
  all: ["vaccinations"] as const,
  chart: (patientId: string, withdrawn: boolean) => ["vaccinations", "chart", patientId, withdrawn] as const,
  vaccines: (inactive: boolean) => ["vaccinations", "vaccines", inactive] as const,
  schedules: (inactive: boolean) => ["vaccinations", "schedules", inactive] as const,
};

export function useImmunizationChart(patientId: string, withdrawn: boolean) {
  return useQuery({
    queryKey: vaccinationKeys.chart(patientId, withdrawn),
    queryFn: ({ signal }) =>
      api.get<ImmunizationChart>(
        `/patients/${patientId}/immunizations`,
        { include_entered_in_error: withdrawn || undefined },
        signal,
      ),
    refetchOnWindowFocus: false,
  });
}

/** Every vaccine, by name (a handful); inactive ones only when asked. */
export function useVaccines(includeInactive: boolean, enabled = true) {
  return useQuery({
    queryKey: vaccinationKeys.vaccines(includeInactive),
    queryFn: ({ signal }) =>
      fetchAllPages<Vaccine>("/vaccines", { include_inactive: includeInactive || undefined }, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useVaccinationSchedules(includeInactive: boolean, enabled = true) {
  return useQuery({
    queryKey: vaccinationKeys.schedules(includeInactive),
    queryFn: ({ signal }) =>
      api.get<VaccinationSchedule[]>(`/vaccination-schedules`, { include_inactive: includeInactive || undefined }, signal),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function invalidateVaccinations(qc: QueryClient, patientId?: string) {
  if (patientId) void invalidateOverview(qc, patientId);
  return qc.invalidateQueries({ queryKey: vaccinationKeys.all });
}
