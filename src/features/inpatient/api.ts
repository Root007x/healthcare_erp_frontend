"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { invalidateAdmissions } from "@/api/admissions";
import { invalidateCashShifts } from "@/api/cashShifts";
import { api } from "@/api/client";
import type { AdmissionAccount } from "@/api/types";

/** Under the shared "admissions" key, so whatever changes the stay refreshes these too. */
export const stayKeys = {
  account: (id: string) => ["admissions", "account", id] as const,
};

/** The stay's money (`billing:read`). Read again each time it's opened: bills change elsewhere. */
export function useStayAccount(admissionId: string, enabled = true) {
  return useQuery({
    queryKey: stayKeys.account(admissionId),
    queryFn: ({ signal }) => api.get<AdmissionAccount>(`/admissions/${admissionId}/account`, undefined, signal),
    enabled,
    staleTime: 0,
  });
}

/** After a discharge, a deposit, settling or a refund: bills, balances and the drawer. */
export function invalidateStayMoney(qc: QueryClient, patientId: string) {
  for (const key of [["invoices"], ["payments"], ["billing", "balance"], ["dashboard"], ["reports"]]) {
    void qc.invalidateQueries({ queryKey: key });
  }
  invalidateCashShifts(qc);
  return invalidateAdmissions(qc, patientId);
}
