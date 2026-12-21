"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Page, Patient, SmsMessage } from "@/api/types";

export const patientKeys = {
  all: ["patients"] as const,
  list: (search: string, offset: number, limit: number) => ["patients", "list", { search, offset, limit }] as const,
  detail: (id: string) => ["patients", "detail", id] as const,
  texts: (id: string, offset: number) => ["patients", "texts", id, offset] as const,
};

/** Texts sent to the patient, newest first (guide 3.2). Operational, never clinical. */
export function usePatientTexts(id: string, offset: number, limit: number) {
  return useQuery({
    queryKey: patientKeys.texts(id, offset),
    queryFn: ({ signal }) => api.get<Page<SmsMessage>>(`/patients/${id}/sms`, { offset, limit }, signal),
    placeholderData: keepPreviousData,
  });
}

/**
 * GET /patients (guide 3.2): name, patient number, phone written any way, or exact
 * national ID; newest registrations first. `enabled: false` holds it until something is
 * typed (pickers). Keeps the previous page while the next loads, so callers that let
 * people choose from the results must check `isPlaceholderData` (see PatientPicker).
 */
export function usePatientSearch(search: string, offset: number, limit = 25, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: patientKeys.list(search, offset, limit),
    queryFn: ({ signal }) =>
      api.get<Page<Patient>>("/patients", { search: search || undefined, offset, limit }, signal),
    enabled: opts.enabled ?? true,
    placeholderData: (prev) => prev,
  });
}

export function usePatient(id: string | undefined, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: patientKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.get<Patient>(`/patients/${id}`, undefined, signal),
    enabled: !!id && (opts.enabled ?? true),
  });
}

/** `GET /patients/by-number/{n}`: case and spaces don't matter; 404 "Patient not found". */
export function fetchPatientByNumber(number: string) {
  return api.get<Patient>(`/patients/by-number/${encodeURIComponent(number.replace(/\s+/g, ""))}`);
}

/** "P-000123", "p123", "P 123": text that can only be a patient number. */
export const PATIENT_NUMBER_RE = /^p-?\s*\d+$/i;

/**
 * Where to send someone after registering a patient they started from another screen
 * (`/patients/new?then=...`): that screen, with `patient=<id>` set so it picks them.
 */
export function returnWithPatient(then: string, patientId: string): string {
  const url = new URL(then, "http://x");
  url.searchParams.set("patient", patientId);
  return url.pathname + url.search;
}

/** The registration link that comes back to `returnTo` with the new patient chosen. */
export function registerHref(returnTo?: string | null): string {
  return returnTo ? `/patients/new?then=${encodeURIComponent(returnTo)}` : "/patients/new";
}
