"use client";

import { keepPreviousData, useQuery, type QueryClient } from "@tanstack/react-query";
import { invalidateAdmissions } from "@/api/admissions";
import { invalidateCashShifts } from "@/api/cashShifts";
import { api, isApiError } from "@/api/client";
import { invalidateOverview } from "@/api/patientChart";
import type { AdmissionAccount, DischargeSummary, FluidChart, MedicationChart, Page, WardNote, WardNoteKind } from "@/api/types";

/** Under the shared "admissions" key, so whatever changes the stay refreshes these too. */
export const stayKeys = {
  account: (id: string) => ["admissions", "account", id] as const,
  // Clinical reads are audited, so they sit outside "admissions": moving a bed doesn't reread them.
  notes: (id: string, kind: WardNoteKind | "", offset: number) => ["ward-care", id, "notes", kind, offset] as const,
  notesOf: (id: string) => ["ward-care", id, "notes"] as const,
  summary: (id: string) => ["ward-care", id, "summary"] as const,
  medicines: (id: string) => ["ward-care", id, "medicines"] as const,
  fluids: (id: string, withdrawn: boolean) => ["ward-care", id, "fluids", withdrawn] as const,
  fluidsOf: (id: string) => ["ward-care", id, "fluids"] as const,
};

/** The stay's money (`billing:read`). Read again each time it's opened: bills change elsewhere. */
export function useStayAccount(admissionId: string, enabled = true) {
  return useQuery({
    queryKey: stayKeys.account(admissionId),
    queryFn: ({ signal }) => api.get<AdmissionAccount>(`/admissions/${admissionId}/account`, undefined, signal),
    enabled,
    staleTime: 0,
  });
}

export const NOTES_PAGE = 20;

/** The stay's ward notes, newest first (`inpatient_care:read`; every view is audited). */
export function useWardNotes(admissionId: string, kind: WardNoteKind | "", offset: number) {
  return useQuery({
    queryKey: stayKeys.notes(admissionId, kind, offset),
    queryFn: ({ signal }) =>
      api.get<Page<WardNote>>(`/admissions/${admissionId}/notes`, { kind: kind || undefined, offset, limit: NOTES_PAGE }, signal),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });
}

/** Fluids in and out, with each hospital day's balance (`inpatient_care:read`; audited). */
export function useFluidChart(admissionId: string, withdrawn: boolean) {
  return useQuery({
    queryKey: stayKeys.fluids(admissionId, withdrawn),
    queryFn: ({ signal }) =>
      api.get<FluidChart>(`/admissions/${admissionId}/fluids`, { include_entered_in_error: withdrawn || undefined }, signal),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });
}

/** Every medicine ordered for the stay, with its doses (`inpatient_care:read`; audited). */
export function useMedicationChart(admissionId: string) {
  return useQuery({
    queryKey: stayKeys.medicines(admissionId),
    queryFn: ({ signal }) => api.get<MedicationChart>(`/admissions/${admissionId}/medications`, undefined, signal),
    refetchOnWindowFocus: false,
  });
}

/** The discharge summary with every version, or null when nobody has written one (audited). */
export function useDischargeSummary(admissionId: string, enabled = true) {
  return useQuery({
    queryKey: stayKeys.summary(admissionId),
    queryFn: ({ signal }) => fetchDischargeSummary(admissionId, signal),
    enabled,
    refetchOnWindowFocus: false,
  });
}

/** Discharge doesn't wait for a signed summary (guide 11.11), so the doctor is reminded. */
export const hasSignedSummary = (s: DischargeSummary | null) => !!s?.versions.some((v) => v.signature);

export async function fetchDischargeSummary(admissionId: string, signal?: AbortSignal): Promise<DischargeSummary | null> {
  try {
    return await api.get<DischargeSummary>(`/admissions/${admissionId}/discharge-summary`, undefined, signal);
  } catch (err) {
    if (isApiError(err) && err.status === 404) return null;
    throw err;
  }
}

/** After an order, a stop or a dose: the chart and the patient's overview. */
export function invalidateMedicines(qc: QueryClient, admissionId: string, patientId: string) {
  void invalidateOverview(qc, patientId);
  return qc.invalidateQueries({ queryKey: stayKeys.medicines(admissionId) });
}

/** After a discharge, a deposit, settling or a refund: bills, balances and the drawer. */
export function invalidateStayMoney(qc: QueryClient, patientId: string) {
  for (const key of [["invoices"], ["payments"], ["billing", "balance"], ["dashboard"], ["reports"]]) {
    void qc.invalidateQueries({ queryKey: key });
  }
  invalidateCashShifts(qc);
  return invalidateAdmissions(qc, patientId);
}
