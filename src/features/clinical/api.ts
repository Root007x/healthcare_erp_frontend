"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api, isApiError } from "@/api/client";
import { invalidatePrescription } from "@/api/prescriptions";
import type {
  Appointment,
  ClinicalNote,
  Consultation,
  ConsultationDetail,
  ConsultationContent,
  ConsultationSummary,
  HistoryCategory,
  HistoryEntry,
  HistoryEntryDetail,
  HistoryStatus,
  Medicine,
  NoteKind,
  Page,
  Prescription,
  Route,
  Severity,
} from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";

/**
 * Every clinical read is audited (guide 3.5 to 3.8), so these queries fetch when a screen
 * opens and after our own writes; they don't poll. The 409 + current_version mechanism
 * covers concurrent edits.
 */
export const clinicalKeys = {
  appointment: (appointmentId: string) => ["clinical", "appointment", appointmentId] as const,
  consultationByAppointment: (appointmentId: string) =>
    ["clinical", "consultation", "by-appointment", appointmentId] as const,
  consultation: (consultationId: string) => ["clinical", "consultation", "detail", consultationId] as const,
  notes: (consultationId: string) => ["clinical", "notes", consultationId] as const,
  /**
   * Under the shared "prescriptions" prefix (`@/api/prescriptions`), so invalidating
   * every prescription also refreshes the consultation's list.
   */
  consultationPrescriptions: (consultationId: string) =>
    ["prescriptions", "by-consultation", consultationId] as const,
  patientConsultations: (patientId: string) => ["clinical", "patient", patientId, "consultations"] as const,
  /** Prefix for every history list of a patient (and the allergy banner). */
  historyAll: (patientId: string) => ["clinical", "patient", patientId, "history"] as const,
  /**
   * The allergy banner reads `category=allergy` without withdrawn entries, which is the
   * same key the history tab uses for its allergy filter.
   */
  history: (patientId: string, category: HistoryCategory | "", includeEnteredInError: boolean) =>
    ["clinical", "patient", patientId, "history", { category, includeEnteredInError }] as const,
  historyEntry: (patientId: string, entryId: string) =>
    ["clinical", "patient", patientId, "history", "entry", entryId] as const,
  medicines: (search: string) => ["clinical", "medicine-search", search] as const,
};

/* ----------------------------------------------------------------- reads */

export function useClinicalAppointment(appointmentId: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: clinicalKeys.appointment(appointmentId ?? ""),
    queryFn: ({ signal }) => api.get<Appointment>(`/appointments/${appointmentId}`, undefined, signal),
    enabled: !!appointmentId && can("appointments:read"),
  });
}

/** `null` means "No consultation has been opened for this appointment" (a normal 404). */
export function fetchConsultationByAppointment(appointmentId: string, signal?: AbortSignal) {
  return api
    .get<ConsultationDetail>(`/appointments/${appointmentId}/consultation`, undefined, signal)
    .catch((e: unknown) => {
      if (isApiError(e) && e.status === 404) return null;
      throw e;
    });
}

export function useConsultationByAppointment(appointmentId: string | undefined) {
  return useQuery({
    queryKey: clinicalKeys.consultationByAppointment(appointmentId ?? ""),
    queryFn: ({ signal }) => fetchConsultationByAppointment(appointmentId!, signal),
    enabled: !!appointmentId,
    staleTime: 60_000,
  });
}

export function fetchConsultation(consultationId: string, signal?: AbortSignal) {
  return api.get<ConsultationDetail>(`/consultations/${consultationId}`, undefined, signal);
}

/** The full record with `versions` (oldest first). Seeded from the by-appointment read. */
export function useConsultation(consultationId: string | undefined, seed?: ConsultationDetail | null) {
  return useQuery({
    queryKey: clinicalKeys.consultation(consultationId ?? ""),
    queryFn: ({ signal }) => fetchConsultation(consultationId!, signal),
    enabled: !!consultationId,
    staleTime: 60_000,
    initialData: () => (seed && seed.id === consultationId ? seed : undefined),
  });
}

export function fetchConsultationNotes(consultationId: string, signal?: AbortSignal) {
  return api.get<ClinicalNote[]>(`/consultations/${consultationId}/notes`, undefined, signal);
}

export function useConsultationNotes(consultationId: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: clinicalKeys.notes(consultationId ?? ""),
    queryFn: ({ signal }) => fetchConsultationNotes(consultationId!, signal),
    enabled: !!consultationId && can("consultations:read"),
    staleTime: 60_000,
  });
}

export function fetchConsultationPrescriptions(consultationId: string, signal?: AbortSignal) {
  return api.get<Prescription[]>(`/consultations/${consultationId}/prescriptions`, undefined, signal);
}

export function useConsultationPrescriptions(consultationId: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: clinicalKeys.consultationPrescriptions(consultationId ?? ""),
    queryFn: ({ signal }) => fetchConsultationPrescriptions(consultationId!, signal),
    enabled: !!consultationId && can("prescriptions:read"),
    staleTime: 60_000,
  });
}

export function usePatientConsultations(patientId: string) {
  return useQuery({
    queryKey: clinicalKeys.patientConsultations(patientId),
    queryFn: ({ signal }) =>
      api.get<ConsultationSummary[]>(`/patients/${patientId}/consultations`, undefined, signal),
    staleTime: 60_000,
  });
}

export function usePatientHistory(
  patientId: string,
  category: HistoryCategory | "" = "",
  includeEnteredInError = false,
  enabled = true,
) {
  return useQuery({
    queryKey: clinicalKeys.history(patientId, category, includeEnteredInError),
    queryFn: ({ signal }) =>
      api.get<HistoryEntry[]>(
        `/patients/${patientId}/medical-history`,
        {
          category: category || undefined,
          include_entered_in_error: includeEnteredInError || undefined,
        },
        signal,
      ),
    enabled: enabled && !!patientId,
    staleTime: 60_000,
  });
}

export function fetchHistoryEntry(patientId: string, entryId: string, signal?: AbortSignal) {
  return api.get<HistoryEntryDetail>(`/patients/${patientId}/medical-history/${entryId}`, undefined, signal);
}

export function useHistoryEntry(patientId: string, entryId: string | null) {
  return useQuery({
    queryKey: clinicalKeys.historyEntry(patientId, entryId ?? ""),
    queryFn: ({ signal }) => fetchHistoryEntry(patientId, entryId!, signal),
    enabled: !!entryId,
    staleTime: 30_000,
  });
}

/** Medicine picker: active medicines only (guide 3.8, 6.7). */
export function useMedicineSearch(search: string) {
  const { can } = useAuth();
  const term = search.trim();
  return useQuery({
    queryKey: clinicalKeys.medicines(term),
    queryFn: ({ signal }) =>
      api.get<Page<Medicine>>("/medicines", { search: term, limit: 20 }, signal),
    enabled: term.length >= 1 && can("medicines:read"),
    staleTime: 60_000,
    select: (page) => page.items.filter((m) => m.is_active),
    placeholderData: (prev) => prev,
  });
}

/* ---------------------------------------------------------------- writes */

export type ConsultationSaveBody = ConsultationContent & { based_on_version: number; change_reason?: string };

export const openConsultation = (appointmentId: string, content: ConsultationContent) =>
  api.post<Consultation>(`/appointments/${appointmentId}/consultation`, content);

export const saveConsultationVersion = (consultationId: string, body: ConsultationSaveBody) =>
  api.post<Consultation>(`/consultations/${consultationId}/versions`, body);

export const signConsultation = (consultationId: string, basedOnVersion: number) =>
  api.post<Consultation>(`/consultations/${consultationId}/sign`, { based_on_version: basedOnVersion });

export const addClinicalNote = (
  consultationId: string,
  body: { kind: NoteKind; text: string; corrects_note_id?: string },
) => api.post<ClinicalNote>(`/consultations/${consultationId}/notes`, body);

export interface PrescriptionItemBody {
  medicine_id: string;
  dose: string;
  route: Route;
  frequency: string;
  duration_days: number | null;
  quantity: number;
  instructions: string | null;
}

export const issuePrescription = (
  consultationId: string,
  body: { items: PrescriptionItemBody[]; notes: string | null; override_reason?: string },
) => api.post<Prescription>(`/consultations/${consultationId}/prescriptions`, body);

export const cancelPrescription = (prescriptionId: string, reason: string) =>
  api.post<Prescription>(`/prescriptions/${prescriptionId}/cancel`, { reason });

export interface HistoryCreateBody {
  category: HistoryCategory;
  title: string;
  details: string | null;
  severity: Severity | null;
  status: "active" | "resolved";
  onset_date: string | null;
}

export const addHistoryEntry = (patientId: string, body: HistoryCreateBody) =>
  api.post<HistoryEntry>(`/patients/${patientId}/medical-history`, body);

export interface HistoryRevisionBody {
  title?: string;
  details?: string | null;
  severity?: Severity | null;
  status?: HistoryStatus;
  onset_date?: string | null;
  change_reason: string;
  based_on_version: number;
}

export const reviseHistoryEntry = (patientId: string, entryId: string, body: HistoryRevisionBody) =>
  api.post<HistoryEntry>(`/patients/${patientId}/medical-history/${entryId}/versions`, body);

/* -------------------------------------------------------------- helpers */

/** After issuing or cancelling: the consultation's list, plus the shared prescription cache. */
export function invalidatePrescriptions(qc: QueryClient, p: { consultationId: string; patientId: string; prescriptionId?: string }) {
  void qc.invalidateQueries({ queryKey: clinicalKeys.consultationPrescriptions(p.consultationId) });
  invalidatePrescription(qc, { id: p.prescriptionId, patientId: p.patientId });
}

export const isForbidden = (e: unknown) => isApiError(e) && e.status === 403;
