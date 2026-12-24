"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Dashboard } from "@/api/types";
import { pollEvery } from "@/lib/polling";

export const dashboardKeys = {
  all: ["dashboard"] as const,
};

/**
 * Polled every 60 seconds while visible (guide 9.1); TanStack pauses it in hidden tabs.
 * Backs off to three minutes while the server answers 503.
 */
export function useDashboard() {
  return useQuery({
    queryKey: dashboardKeys.all,
    queryFn: ({ signal }) => api.get<Dashboard>("/dashboard", undefined, signal),
    refetchInterval: pollEvery(60_000),
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  });
}
