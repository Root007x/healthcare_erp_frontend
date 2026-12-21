"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api, isApiError } from "./client";
import type { CashShift } from "./types";
import { useAuth } from "@/auth/AuthProvider";

/**
 * One cache for the cashier's own drawer (guide 3.9). Every screen that moves cash
 * (payments and refunds at the billing desk; later deposits, doctor payouts and supplier
 * payments) reads and refreshes it here.
 */
export const cashShiftKeys = {
  all: ["cash-shifts"] as const,
  mine: ["cash-shifts", "current"] as const,
  detail: (id: string) => ["cash-shifts", "detail", id] as const,
  list: (f: object) => ["cash-shifts", "list", f] as const,
};

/** Who works a drawer: taking or giving back cash, or paying suppliers (`cash_shifts:manage` alone has none). */
export function useHandlesCash() {
  const { canAny } = useAuth();
  return canAny("billing:collect", "billing:refund", "purchasing:pay");
}

/** The user's open shift, or null when there is none (`404 You have no open cash shift`). */
export function useMyCashShift(opts: { enabled?: boolean } = {}) {
  const handlesCash = useHandlesCash();
  return useQuery({
    queryKey: cashShiftKeys.mine,
    queryFn: async ({ signal }) => {
      try {
        return await api.get<CashShift>("/cash-shifts/current", undefined, signal);
      } catch (e) {
        if (isApiError(e) && e.status === 404) return null;
        throw e;
      }
    },
    enabled: handlesCash && (opts.enabled ?? true),
  });
}

/** After cash moved, or a shift opened or closed: the drawer's figures changed. */
export function invalidateCashShifts(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: cashShiftKeys.all });
}
