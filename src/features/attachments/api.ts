"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { fetchAllPages } from "@/api/paging";
import type { Attachment } from "@/api/types";

/** A patient's files (guide 3.2), newest first; withdrawn ones only when asked. Audited. */
export const attachmentKeys = {
  list: (patientId: string, withdrawn: boolean) => ["attachments", patientId, withdrawn] as const,
};

export function useAttachments(patientId: string, withdrawn: boolean) {
  return useQuery({
    queryKey: attachmentKeys.list(patientId, withdrawn),
    queryFn: ({ signal }) =>
      fetchAllPages<Attachment>(`/patients/${patientId}/attachments`, { include_withdrawn: withdrawn || undefined }, signal),
    refetchOnWindowFocus: false,
  });
}

export function invalidateAttachments(qc: QueryClient, patientId: string) {
  return qc.invalidateQueries({ queryKey: ["attachments", patientId] });
}
