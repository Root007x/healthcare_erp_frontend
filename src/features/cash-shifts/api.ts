"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { cashShiftKeys } from "@/api/cashShifts";
import type { CashShift, CashShiftDetail, Page } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";

export interface ShiftFilters {
  cashier_id?: string;
  open?: boolean;
  date_from?: string;
  date_to?: string;
  offset?: number;
  limit?: number;
}

/** One shift with its cash lines: one's own, or anyone's with `cash_shifts:manage`. */
export function useCashShift(id: string | undefined) {
  return useQuery({
    queryKey: cashShiftKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.get<CashShiftDetail>(`/cash-shifts/${id}`, undefined, signal),
    enabled: !!id,
  });
}

/** Every cashier's shifts, newest first (managers). */
export function useCashShifts(filters: ShiftFilters, opts: { enabled?: boolean } = {}) {
  const { can } = useAuth();
  return useQuery({
    queryKey: cashShiftKeys.list(filters),
    queryFn: ({ signal }) =>
      api.get<Page<CashShift>>(
        "/cash-shifts",
        {
          cashier_id: filters.cashier_id,
          open: filters.open,
          date_from: filters.date_from,
          date_to: filters.date_to,
          offset: filters.offset ?? 0,
          limit: filters.limit ?? 50,
        },
        signal,
      ),
    enabled: can("cash_shifts:manage") && (opts.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}
