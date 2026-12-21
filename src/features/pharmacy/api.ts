"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { invalidatePrescription } from "@/api/prescriptions";
import { fetchAllPages } from "@/api/paging";
import type {
  Batch,
  Dispensation,
  ExpiringBatch,
  Medicine,
  MedicineForm,
  MedicineReturn,
  Page,
  PaymentMethod,
  StockMovement,
  StockRow,
} from "@/api/types";

/**
 * Query keys for the pharmacy module. Everything under "pharmacy" is stock data that a
 * delivery, adjustment or dispensing can change, so one invalidation of `pharmacyKeys.all`
 * refreshes stock lists, batches and ledgers together. Prescriptions and their dispensing
 * status live in the shared cache (`@/api/prescriptions`), with the clinical screens.
 */
export const pharmacyKeys = {
  all: ["pharmacy"] as const,
  stock: () => ["pharmacy", "stock"] as const,
  lowStock: () => ["pharmacy", "low-stock"] as const,
  expiring: (days: number) => ["pharmacy", "expiring", { days }] as const,
  batchesOf: (medicineId: string) => ["pharmacy", "batches", medicineId] as const,
  batches: (medicineId: string, includeEmpty: boolean) => ["pharmacy", "batches", medicineId, { includeEmpty }] as const,
  batch: (batchId: string) => ["pharmacy", "batch", batchId] as const,
  movements: (batchId: string) => ["pharmacy", "movements", batchId] as const,
  handover: (dispensationId: string) => ["pharmacy", "handover", dispensationId] as const,
};

export const medicineKeys = {
  all: ["medicines"] as const,
  list: (f: MedicineFilters) => ["medicines", "list", f] as const,
  detail: (id: string) => ["medicines", "detail", id] as const,
  otc: ["medicines", "otc"] as const,
};

/* ------------------------------------------------------------------ stock */

export function useStock() {
  return useQuery({
    queryKey: pharmacyKeys.stock(),
    queryFn: ({ signal }) => api.get<StockRow[]>("/pharmacy/stock", undefined, signal),
  });
}

export function useLowStock(enabled = true) {
  return useQuery({
    queryKey: pharmacyKeys.lowStock(),
    queryFn: ({ signal }) => api.get<StockRow[]>("/pharmacy/low-stock", undefined, signal),
    enabled,
  });
}

export function useExpiring(days: number, enabled = true) {
  return useQuery({
    queryKey: pharmacyKeys.expiring(days),
    queryFn: ({ signal }) => api.get<ExpiringBatch[]>("/pharmacy/expiring", { days }, signal),
    enabled,
    placeholderData: (prev) => prev,
  });
}

/* -------------------------------------------------------------- medicines */

export interface MedicineFilters {
  search: string;
  form: string;
  includeInactive: boolean;
  offset: number;
  limit: number;
}

export function useMedicines(f: MedicineFilters) {
  return useQuery({
    queryKey: medicineKeys.list(f),
    queryFn: ({ signal }) =>
      api.get<Page<Medicine>>(
        "/medicines",
        {
          search: f.search || undefined,
          form: (f.form as MedicineForm) || undefined,
          include_inactive: f.includeInactive || undefined,
          offset: f.offset,
          limit: f.limit,
        },
        signal,
      ),
    placeholderData: (prev) => prev,
  });
}

export function useMedicine(id: string | undefined) {
  return useQuery({
    queryKey: medicineKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.get<Medicine>(`/medicines/${id}`, undefined, signal),
    enabled: !!id,
  });
}

export function fetchBatches(medicineId: string, includeEmpty: boolean, signal?: AbortSignal) {
  return api.get<Batch[]>(
    `/medicines/${medicineId}/batches`,
    { include_empty: includeEmpty || undefined },
    signal,
  );
}

export function useBatches(medicineId: string, includeEmpty: boolean, enabled = true) {
  return useQuery({
    queryKey: pharmacyKeys.batches(medicineId, includeEmpty),
    queryFn: ({ signal }) => fetchBatches(medicineId, includeEmpty, signal),
    enabled,
    placeholderData: (prev) => prev,
  });
}

/* ---------------------------------------------------------------- batches */

export function useBatch(id: string | undefined) {
  return useQuery({
    queryKey: pharmacyKeys.batch(id ?? ""),
    queryFn: ({ signal }) => api.get<Batch>(`/batches/${id}`, undefined, signal),
    enabled: !!id,
  });
}

export function useMovements(id: string | undefined) {
  return useQuery({
    queryKey: pharmacyKeys.movements(id ?? ""),
    queryFn: ({ signal }) => api.get<StockMovement[]>(`/batches/${id}/movements`, undefined, signal),
    enabled: !!id,
  });
}

/** Everything the counter may sell without a prescription (`GET /medicines?otc=true`). */
export function useOtcMedicines() {
  return useQuery({
    queryKey: medicineKeys.otc,
    queryFn: ({ signal }) => fetchAllPages<Medicine>("/medicines", { otc: true }, signal),
  });
}

/* ------------------------------------------------------------- dispensing */

export interface DispenseLine {
  prescription_item_id: string;
  quantity: number;
}

export function dispense(prescriptionId: string, items: DispenseLine[]) {
  return api.post<Dispensation>(`/prescriptions/${prescriptionId}/dispense`, { items });
}

/** One handover (prescription or counter sale) with what came back (guide 3.10). */
export function fetchHandover(id: string, signal?: AbortSignal) {
  return api.get<Dispensation>(`/pharmacy/dispensations/${id}`, undefined, signal);
}

export function useHandover(id: string | undefined) {
  return useQuery({
    queryKey: pharmacyKeys.handover(id ?? ""),
    queryFn: ({ signal }) => fetchHandover(id!, signal),
    enabled: !!id,
  });
}

export interface SaleLine {
  medicine_id: string;
  quantity: number;
}

export function sell(body: { patient_id: string; items: SaleLine[]; override_reason?: string }) {
  return api.post<Dispensation>("/pharmacy/sales", body);
}

export interface ReturnLine {
  dispensation_item_id: string;
  quantity: number;
  resellable: boolean;
}

export function returnMedicines(
  dispensationId: string,
  body: { items: ReturnLine[]; reason: string; refund_method?: PaymentMethod },
) {
  return api.post<MedicineReturn>(`/pharmacy/dispensations/${dispensationId}/returns`, body);
}

/* ----------------------------------------------------------- invalidation */

/** After any stock write: stock lists, batches, ledgers, dashboard. */
export function invalidateStock(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: pharmacyKeys.all });
  void qc.invalidateQueries({ queryKey: ["dashboard"] });
  void qc.invalidateQueries({ queryKey: ["reports"] });
}

/**
 * A counter sale or a return: stock moved and an invoice was issued or lowered (maybe with
 * money back), so stock, the handover, billing, cash shifts and balances all refresh.
 */
export function invalidateAfterHandover(qc: QueryClient) {
  invalidateStock(qc);
  void qc.invalidateQueries({ queryKey: ["invoices"] });
  void qc.invalidateQueries({ queryKey: ["billing"] });
  void qc.invalidateQueries({ queryKey: ["payments"] });
  void qc.invalidateQueries({ queryKey: ["cash-shifts"] });
  void qc.invalidateQueries({
    predicate: (q) => q.queryKey.some((k) => typeof k === "string" && k.includes("balance")),
  });
}

/**
 * Dispensing changes the prescription's dispensing status and issues an invoice: refresh
 * the shared prescription cache, billing lists and patient balances too. Billing keys
 * live in another module, so match them by prefix.
 */
export function invalidateAfterDispense(qc: QueryClient, rx: { id: string; patientId?: string }) {
  invalidateStock(qc);
  invalidatePrescription(qc, { id: rx.id, patientId: rx.patientId });
  void qc.invalidateQueries({ queryKey: ["invoices"] });
  void qc.invalidateQueries({ queryKey: ["billing"] });
  void qc.invalidateQueries({
    predicate: (q) => q.queryKey.some((k) => typeof k === "string" && k.includes("balance")),
  });
}
