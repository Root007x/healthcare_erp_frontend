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
  WardOrder,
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
  wardOrders: ["pharmacy", "ward-orders"] as const,
  handover: (dispensationId: string) => ["pharmacy", "handover", dispensationId] as const,
};

export const medicineKeys = {
  all: ["medicines"] as const,
  list: (f: MedicineFilters) => ["medicines", "list", f] as const,
  detail: (id: string) => ["medicines", "detail", id] as const,
  otc: ["medicines", "otc"] as const,
};

/* ------------------------------------------------------------------ stock */

export function useStock(enabled = true) {
  return useQuery({
    enabled,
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

/** The running orders of patients in hospital, by stay (audited once per patient). */
export function useWardOrders() {
  return useQuery({
    queryKey: pharmacyKeys.wardOrders,
    queryFn: ({ signal }) => fetchAllPages<WardOrder>("/pharmacy/ward-orders", {}, signal),
    refetchOnWindowFocus: false,
  });
}

/** Units of a stay's running orders sent to the ward: stock and an invoice in one step. */
export function supplyWard(admissionId: string, items: { medication_order_id: string; quantity: number }[]) {
  return api.post<Dispensation>("/pharmacy/ward-supplies", { admission_id: admissionId, items });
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
  // A ward supply and its returns also change the stay's account and medicine chart.
  void qc.invalidateQueries({ queryKey: ["admissions"] });
  void qc.invalidateQueries({ queryKey: ["ward-care"] });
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
