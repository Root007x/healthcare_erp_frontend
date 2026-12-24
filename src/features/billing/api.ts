"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { invalidateCashShifts } from "@/api/cashShifts";
import { invalidateClaims } from "@/api/payers";
import type {
  Appointment,
  CreditKind,
  CreditNoteListed,
  DuesReport,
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

export interface InvoiceFilters {
  patient_id?: string;
  issued_from?: string;
  issued_to?: string;
  include_void?: boolean;
  offset?: number;
  limit?: number;
}

export interface CreditNoteFilters {
  kind?: CreditKind | "";
  issued_from?: string;
  issued_to?: string;
  include_cancelled?: boolean;
  offset?: number;
  limit?: number;
}

export interface DuesFilters {
  min_days?: number;
  sort?: "amount" | "oldest";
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
  creditNotesAll: ["credit-notes"] as const,
  creditNoteList: (f: CreditNoteFilters) => ["credit-notes", "list", f] as const,
  dues: (f: DuesFilters) => ["reports", "dues", f] as const,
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
 * patient's balance, invoice lists, claims on insurers, the cashier's drawer and the
 * dashboard's figures.
 */
export function invalidateAfterMoney(qc: QueryClient, invoiceId?: string) {
  if (invoiceId) void qc.invalidateQueries({ queryKey: billingKeys.invoice(invoiceId) });
  void qc.invalidateQueries({ queryKey: billingKeys.invoicesAll });
  void qc.invalidateQueries({ queryKey: billingKeys.paymentsAll });
  void qc.invalidateQueries({ queryKey: billingKeys.balancesAll });
  void qc.invalidateQueries({ queryKey: ["dashboard"] });
  void qc.invalidateQueries({ queryKey: ["reports"] });
  void qc.invalidateQueries({ queryKey: billingKeys.creditNotesAll });
  invalidateCashShifts(qc);
  invalidateClaims(qc);
}

/* ---------------------------------------------------------------- queries */

export function useInvoices(filters: InvoiceFilters, opts: { enabled?: boolean } = {}) {
  const { can } = useAuth();
  return useQuery({
    queryKey: billingKeys.invoiceList(filters),
    queryFn: ({ signal }) =>
      api.get<Page<Invoice>>(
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
    queryFn: ({ signal }) => api.get<Invoice>(`/invoices/${id}`, undefined, signal),
    enabled: !!id && (opts.enabled ?? true),
  });
}

export function usePayment(id: string | undefined) {
  return useQuery({
    queryKey: billingKeys.payment(id ?? ""),
    queryFn: ({ signal }) => api.get<Payment>(`/payments/${id}`, undefined, signal),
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

/** Everyone's credit notes, newest first, for a manager to look over (guide 3.9). */
export function useCreditNotes(filters: CreditNoteFilters, opts: { enabled?: boolean } = {}) {
  const { can } = useAuth();
  return useQuery({
    queryKey: billingKeys.creditNoteList(filters),
    queryFn: ({ signal }) =>
      api.get<Page<CreditNoteListed>>(
        "/credit-notes",
        {
          kind: filters.kind || undefined,
          issued_from: filters.issued_from,
          issued_to: filters.issued_to,
          include_cancelled: filters.include_cancelled || undefined,
          offset: filters.offset ?? 0,
          limit: filters.limit ?? 50,
        },
        signal,
      ),
    enabled: can("billing:read") && (opts.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}

/** Everything patients owe as of today (guide 3.11): no period, not paged. */
export function useDues(filters: DuesFilters) {
  const { canAny } = useAuth();
  return useQuery({
    queryKey: billingKeys.dues(filters),
    queryFn: ({ signal }) =>
      api.get<DuesReport>("/reports/dues", { min_days: filters.min_days || undefined, sort: filters.sort }, signal),
    enabled: canAny("billing:read", "reports:financial"),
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
export function isPharmacyInvoice(inv: { items?: Pick<InvoiceLine, "medicine_id">[] }) {
  return (inv.items ?? []).some((l) => l.medicine_id !== null);
}
