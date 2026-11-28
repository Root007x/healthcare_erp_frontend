"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { DispensingStatus, Prescription } from "./types";
import { useAuth } from "@/auth/AuthProvider";

/**
 * One cache for prescriptions, shared by the clinical and pharmacy screens, so a
 * prescription cancelled by the doctor can't show as Active at the dispensing counter.
 * Every read of a prescription is audited (guide 3.8), so screens choose their staleTime.
 */
export const prescriptionKeys = {
  all: ["prescriptions"] as const,
  detail: (id: string) => ["prescriptions", "detail", id] as const,
  dispensing: (id: string) => ["prescriptions", "dispensing", id] as const,
  /** Prefix for every list of one patient's prescriptions. */
  byPatientAll: (patientId: string) => ["prescriptions", "by-patient", patientId] as const,
  byPatient: (patientId: string, includeCancelled = false) =>
    ["prescriptions", "by-patient", patientId, { includeCancelled }] as const,
};

export function fetchPrescription(id: string, signal?: AbortSignal) {
  return api.get<Prescription>(`/prescriptions/${id}`, undefined, signal);
}

export function fetchDispensingStatus(id: string, signal?: AbortSignal) {
  return api.get<DispensingStatus>(`/prescriptions/${id}/dispensing`, undefined, signal);
}

/** The 403 for a role without access is the server's to give; screens are already guarded. */
export function usePrescription(id: string | undefined, options: { staleTime?: number; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: prescriptionKeys.detail(id ?? ""),
    queryFn: ({ signal }) => fetchPrescription(id!, signal),
    enabled: (options.enabled ?? true) && !!id,
    staleTime: options.staleTime ?? 0,
  });
}

/** Prescribed, dispensed and remaining per item. Needs pharmacy:read and prescriptions:read (guide 5.2). */
export function useDispensingStatus(id: string | undefined, enabled = true) {
  const { canAll } = useAuth();
  return useQuery({
    queryKey: prescriptionKeys.dispensing(id ?? ""),
    queryFn: ({ signal }) => fetchDispensingStatus(id!, signal),
    enabled: enabled && !!id && canAll("pharmacy:read", "prescriptions:read"),
  });
}

export function usePatientPrescriptionList(
  patientId: string | null | undefined,
  includeCancelled = false,
  options: { staleTime?: number; enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: prescriptionKeys.byPatient(patientId ?? "", includeCancelled),
    queryFn: ({ signal }) =>
      api.get<Prescription[]>(
        `/patients/${patientId}/prescriptions`,
        { include_cancelled: includeCancelled || undefined },
        signal,
      ),
    enabled: (options.enabled ?? true) && !!patientId,
    staleTime: options.staleTime ?? 0,
    placeholderData: (prev) => prev,
  });
}

/**
 * After issuing, cancelling or dispensing: the prescription, its dispensing status and
 * the patient's lists. Pass what you know; with neither, every prescription refetches.
 */
export function invalidatePrescription(qc: QueryClient, p: { id?: string; patientId?: string } = {}) {
  if (!p.id && !p.patientId) {
    void qc.invalidateQueries({ queryKey: prescriptionKeys.all });
    return;
  }
  if (p.id) {
    void qc.invalidateQueries({ queryKey: prescriptionKeys.detail(p.id) });
    void qc.invalidateQueries({ queryKey: prescriptionKeys.dispensing(p.id) });
  }
  if (p.patientId) void qc.invalidateQueries({ queryKey: prescriptionKeys.byPatientAll(p.patientId) });
}
