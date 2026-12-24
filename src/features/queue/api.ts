"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Queue } from "@/api/types";
import { pollEvery } from "@/lib/polling";

export const QUEUE_POLL_MS = 12_000;

export const queueKeys = {
  all: ["queue"] as const,
  doctor: (doctorId: string) => ["queue", doctorId, "today"] as const,
};

/**
 * Today's queue for one doctor, polled (guide 9.1). TanStack Query pauses the interval
 * while the tab is hidden (refetchIntervalInBackground defaults to false).
 */
export function useQueue(doctorId: string | null) {
  return useQuery({
    queryKey: queueKeys.doctor(doctorId ?? ""),
    queryFn: ({ signal }) => api.get<Queue>(`/doctors/${doctorId}/queue`, undefined, signal),
    enabled: !!doctorId,
    refetchInterval: pollEvery(QUEUE_POLL_MS),
    staleTime: 5_000,
    refetchOnWindowFocus: true,
  });
}
