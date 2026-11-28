"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type {
  Appointment,
  Invoice,
  InvoiceLine,
  Page,
  Patient,
  PatientBalance,
  Payment,
  Service,
  ServiceCategory,
} from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";

/* ------------------------------------------------------------------ types */

/**
 * Lines may carry more than the shared type says: pharmacy invoices bill dispensed
 * medicines, which have no `service_id` and may name the dispensation.
 */
export type BillingInvoiceLine = InvoiceLine & {
  dispensation_id?: string | null;
  medicine?: { id: string; name: string } | null;
};

export type BillingInvoice = Omit<Invoice, "items"> & { items: BillingInvoiceLine[] };

/** List rows may leave out lines and payments. */
export type InvoiceRow = Omit<Invoice, "items" | "payments"> & {
  items?: BillingInvoiceLine[];
  payments?: Payment[];
};

/** `GET /payments/{id}` may add the invoice number and currency; the invoice is fetched anyway. */
export type BillingPayment = Payment & { invoice_number?: string; currency?: string };

export interface InvoiceFilters {
  patient_id?: string;
  issued_from?: string;
  issued_to?: string;
  include_void?: boolean;
  offset?: number;
  limit?: number;
}

export interface ServiceFilters {
  search?: string;
  category?: ServiceCategory | "";
  include_inactive?: boolean;
  offset?: number;
  limit?: number;
}

/* ------------------------------------------------------------- query keys */

export const billingKeys = {
  invoicesAll: ["invoices"] as const,
  invoiceList: (f: InvoiceFilters) => ["invoices", "list", f] as const,
  invoice: (id: string) => ["invoices", "detail", id] as const,
  paymentsAll: ["payments"] as const,
  payment: (id: string) => ["payments", "detail", id] as const,
  balancesAll: ["billing", "balance"] as const,
  balance: (patientId: string) => ["billing", "balance", patientId] as const,
  servicesAll: ["services"] as const,
  serviceList: (f: ServiceFilters) => ["services", "list", f] as const,
  patientSearch: (search: string) => ["patients", "billing-search", search] as const,
  patientAppointments: (patientId: string) => ["appointments", "billing-picker", patientId] as const,
  appointment: (id: string) => ["appointments", "billing-check", id] as const,
};

/**
 * Everything a money write can change (guide 9.2): the invoice, its payments, the
 * patient's balance, invoice lists and the dashboard's figures.
 */
export function invalidateAfterMoney(qc: QueryClient, invoiceId?: string) {
  if (invoiceId) void qc.invalidateQueries({ queryKey: billingKeys.invoice(invoiceId) });
  void qc.invalidateQueries({ queryKey: billingKeys.invoicesAll });
  void qc.invalidateQueries({ queryKey: billingKeys.paymentsAll });
  void qc.invalidateQueries({ queryKey: billingKeys.balancesAll });
  void qc.invalidateQueries({ queryKey: ["dashboard"] });
  void qc.invalidateQueries({ queryKey: ["reports"] });
}

/* ---------------------------------------------------------------- queries */

export function useInvoices(filters: InvoiceFilters, opts: { enabled?: boolean } = {}) {
  const { can } = useAuth();
  return useQuery({
    queryKey: billingKeys.invoiceList(filters),
    queryFn: ({ signal }) =>
      api.get<Page<InvoiceRow>>(
        "/invoices",
        {
          patient_id: filters.patient_id,
          issued_from: filters.issued_from,
          issued_to: filters.issued_to,
          include_void: filters.include_void || undefined,
          offset: filters.offset ?? 0,
          limit: filters.limit ?? 50,
        },
        signal,
      ),
    enabled: can("billing:read") && (opts.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}

export function useInvoice(id: string | undefined, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: billingKeys.invoice(id ?? ""),
    queryFn: ({ signal }) => api.get<BillingInvoice>(`/invoices/${id}`, undefined, signal),
    enabled: !!id && (opts.enabled ?? true),
  });
}

export function usePayment(id: string | undefined) {
  return useQuery({
    queryKey: billingKeys.payment(id ?? ""),
    queryFn: ({ signal }) => api.get<BillingPayment>(`/payments/${id}`, undefined, signal),
    enabled: !!id,
  });
}

export function usePatientBalance(patientId: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: billingKeys.balance(patientId ?? ""),
    queryFn: ({ signal }) => api.get<PatientBalance>(`/patients/${patientId}/balance`, undefined, signal),
    enabled: !!patientId && can("billing:read"),
  });
}

export function useServices(filters: ServiceFilters, opts: { enabled?: boolean } = {}) {
  const { can } = useAuth();
  return useQuery({
    queryKey: billingKeys.serviceList(filters),
    queryFn: ({ signal }) =>
      api.get<Page<Service>>(
        "/services",
        {
          search: filters.search || undefined,
          category: filters.category || undefined,
          include_inactive: filters.include_inactive || undefined,
          offset: filters.offset ?? 0,
          limit: filters.limit ?? 50,
        },
        signal,
      ),
    enabled: can("services:read") && (opts.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}

/** Patient finder for the desk: only searches once something is typed. */
export function useBillingPatientSearch(search: string, limit = 8) {
  const { can } = useAuth();
  return useQuery({
    queryKey: [...billingKeys.patientSearch(search), limit],
    queryFn: ({ signal }) => api.get<Page<Patient>>("/patients", { search, limit, offset: 0 }, signal),
    enabled: can("patients:read") && search.length > 0,
    placeholderData: (prev) => prev,
  });
}

export function useBillingPatient(id: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["patients", "detail", id ?? ""],
    queryFn: ({ signal }) => api.get<Patient>(`/patients/${id}`, undefined, signal),
    enabled: !!id && can("patients:read"),
  });
}

/** Recent visits to attach an invoice to. Must be this patient's (guide 3.9). */
export function usePatientAppointments(patientId: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: billingKeys.patientAppointments(patientId ?? ""),
    queryFn: async ({ signal }) => {
      const page = await api.get<Page<Appointment>>(
        "/appointments",
        { patient_id: patientId, limit: 30, offset: 0 },
        signal,
      );
      return [...page.items].sort((a, b) =>
        (b.start_at ?? b.queue_date).localeCompare(a.start_at ?? a.queue_date),
      );
    },
    enabled: !!patientId && can("appointments:read"),
  });
}

export function useAppointmentCheck(id: string | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: billingKeys.appointment(id ?? ""),
    queryFn: ({ signal }) => api.get<Appointment>(`/appointments/${id}`, undefined, signal),
    enabled: !!id && can("appointments:read"),
    retry: false,
  });
}

/* ---------------------------------------------------------------- helpers */

/**
 * Invoices that bill dispensed medicines can't be voided; they're corrected with a
 * refund (guide 3.9).
 */
export function isPharmacyInvoice(inv: Pick<BillingInvoice, "source"> & { items?: BillingInvoiceLine[] }) {
  if (inv.source === "pharmacy") return true;
  return (inv.items ?? []).some((l) => !l.service_id || !!l.dispensation_id || !!l.medicine);
}
