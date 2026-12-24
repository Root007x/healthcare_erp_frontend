"use client";

import { keepPreviousData, useQuery, type QueryClient } from "@tanstack/react-query";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "./client";
import { fetchAllPages } from "./paging";
import { invalidateOverview } from "./patientChart";
import type { Admission, AdmissionStatus, BedBoard, Page, Ward } from "./types";
import { pollEvery } from "@/lib/polling";

/**
 * One cache for wards, beds and stays (guide 3.15): the bed board, the admission screens,
 * the patient's chart and whatever links to a stay read it here. Admissions hold no
 * clinical text, so reading them isn't audited.
 */
export interface AdmissionFilters {
  status: AdmissionStatus | "";
  doctor_id: string;
  ward_id: string;
  offset: number;
}

export const ADMISSIONS_PAGE = 50;

export const admissionKeys = {
  all: ["admissions"] as const,
  detail: (id: string) => ["admissions", "detail", id] as const,
  list: (f: AdmissionFilters) => ["admissions", "list", f] as const,
  patient: (patientId: string) => ["admissions", "patient", patientId] as const,
  wardsAll: ["wards"] as const,
  board: ["wards", "board"] as const,
  wards: (inactive: boolean) => ["wards", "list", inactive] as const,
};

/** Every bed in use and who is in it. Other desks admit and discharge meanwhile, so it polls. */
export function useBedBoard(enabled = true) {
  const { can } = useAuth();
  return useQuery({
    queryKey: admissionKeys.board,
    queryFn: ({ signal }) => api.get<BedBoard>("/wards/board", undefined, signal),
    enabled: enabled && can("admissions:read"),
    refetchInterval: pollEvery(30_000),
  });
}

/** Wards by name with all their beds; closed wards only when asked. */
export function useWards(includeInactive = false, enabled = true) {
  const { can } = useAuth();
  return useQuery({
    queryKey: admissionKeys.wards(includeInactive),
    queryFn: ({ signal }) => fetchAllPages<Ward>("/wards", { include_inactive: includeInactive || undefined }, signal),
    enabled: enabled && can("admissions:read"),
    staleTime: 60_000,
  });
}

export function useAdmissions(filters: AdmissionFilters) {
  return useQuery({
    queryKey: admissionKeys.list(filters),
    queryFn: ({ signal }) =>
      api.get<Page<Admission>>(
        "/admissions",
        {
          status: filters.status || undefined,
          doctor_id: filters.doctor_id || undefined,
          ward_id: filters.ward_id || undefined,
          offset: filters.offset,
          limit: ADMISSIONS_PAGE,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useAdmission(id: string) {
  return useQuery({
    queryKey: admissionKeys.detail(id),
    queryFn: ({ signal }) => api.get<Admission>(`/admissions/${id}`, undefined, signal),
  });
}

/** A patient's stays, newest first, cancelled ones included. */
export function usePatientAdmissions(patientId: string | null | undefined, enabled = true) {
  const { can } = useAuth();
  return useQuery({
    queryKey: admissionKeys.patient(patientId ?? ""),
    queryFn: ({ signal }) => fetchAllPages<Admission>("/admissions", { patient_id: patientId }, signal),
    enabled: enabled && !!patientId && can("admissions:read"),
  });
}

/** After admitting, moving, discharging or cancelling: the stays, the board, the overview. */
export function invalidateAdmissions(qc: QueryClient, patientId?: string) {
  if (patientId) void invalidateOverview(qc, patientId);
  void qc.invalidateQueries({ queryKey: admissionKeys.wardsAll });
  return qc.invalidateQueries({ queryKey: admissionKeys.all });
}

/** After a ward or bed changed: wards and the board; stays name their beds too. */
export const invalidateWards = (qc: QueryClient) => invalidateAdmissions(qc);
