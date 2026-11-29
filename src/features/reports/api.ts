"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { AppointmentsReport, PatientsReport, PharmacyReport, RevenueReport } from "@/api/types";

/** The report shapes live in `@/api/types` (guide 3.11, backend `app/schemas/report.py`). */
export type ReportName = "revenue" | "appointments" | "patients" | "pharmacy";

export interface ReportMap {
  revenue: RevenueReport;
  appointments: AppointmentsReport;
  patients: PatientsReport;
  pharmacy: PharmacyReport;
}

export const reportKeys = {
  all: ["reports"] as const,
  report: (name: ReportName, from: string, to: string) => ["reports", name, { from, to }] as const,
};

export function useReport<N extends ReportName>(name: N, from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: reportKeys.report(name, from, to),
    queryFn: ({ signal }) =>
      api.get<ReportMap[N]>(`/reports/${name}`, { date_from: from, date_to: to }, signal),
    enabled,
    // Keep the previous period on screen while a new one loads, but never another report.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === name ? prev : undefined),
    // Reports are fetched on demand, plus a refresh button (guide 9.1).
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}
