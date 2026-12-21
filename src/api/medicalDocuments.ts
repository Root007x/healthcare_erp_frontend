"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { Certificate, ReferralLetter } from "./types";

/**
 * One cache for certificates and referral letters (guide 3.6), shared by the
 * consultation screen and the patient chart. Each read is audited, so lists aren't
 * refetched on focus.
 */
export const documentKeys = {
  all: ["medical-documents"] as const,
  certificates: (patientId: string) => ["medical-documents", "certificates", patientId] as const,
  letters: (patientId: string) => ["medical-documents", "letters", patientId] as const,
};

export function usePatientCertificates(patientId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: documentKeys.certificates(patientId ?? ""),
    queryFn: ({ signal }) => api.get<Certificate[]>(`/patients/${patientId}/certificates`, undefined, signal),
    enabled: enabled && !!patientId,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function usePatientReferralLetters(patientId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: documentKeys.letters(patientId ?? ""),
    queryFn: ({ signal }) => api.get<ReferralLetter[]>(`/patients/${patientId}/referral-letters`, undefined, signal),
    enabled: enabled && !!patientId,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function invalidateDocuments(qc: QueryClient) {
  return qc.invalidateQueries({ queryKey: documentKeys.all });
}

export const certificatePdf = (c: Pick<Certificate, "id">) => `/certificates/${c.id}/pdf`;
export const letterPdf = (l: Pick<ReferralLetter, "id">) => `/referral-letters/${l.id}/pdf`;
