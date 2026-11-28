"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Day, Money, Report, Uuid } from "@/api/types";

/**
 * Row shapes follow guide 3.11. Field names for the day and the doctor/medicine are not
 * spelled out there, so the accessors below accept the likely variants.
 */

export type ReportName = "revenue" | "appointments" | "patients" | "pharmacy";

export interface DailyRow {
  date?: Day;
  day?: Day;
}

export interface RevenueRow extends DailyRow {
  invoices: number;
  invoiced: Money;
  discounts: Money;
  payments: number;
  collected: Money;
  refunds: number;
  refunded: Money;
  net_collected: Money;
}
export type RevenueTotals = Omit<RevenueRow, "date" | "day">;

export interface AppointmentsRow {
  doctor?: { id: Uuid; full_name: string } | null;
  doctor_id?: Uuid;
  doctor_name?: string;
  total: number;
  walk_ins: number;
  completed: number;
  cancelled: number;
  no_show: number;
  open: number;
}
export type AppointmentsTotals = Omit<AppointmentsRow, "doctor" | "doctor_id" | "doctor_name">;

export interface PatientsRow extends DailyRow {
  registered: number;
  visits: number;
  patients_seen: number;
}
export type PatientsTotals = Partial<Omit<PatientsRow, "date" | "day">>;

export interface PharmacyRow {
  medicine?: { id: Uuid; name: string; strength?: string | null; form?: string | null } | null;
  medicine_id?: Uuid;
  medicine_name?: string;
  strength?: string | null;
  received: number;
  dispensed: number;
  adjusted: number;
  written_off: number;
  dispensed_value: Money;
}
export type PharmacyTotals = Partial<Omit<PharmacyRow, "medicine" | "medicine_id" | "medicine_name" | "strength">>;

export type RevenueReport = Report<RevenueRow, Partial<RevenueTotals>>;
export type AppointmentsReport = Report<AppointmentsRow, Partial<AppointmentsTotals>>;
export type PatientsReport = Report<PatientsRow, PatientsTotals>;
export type PharmacyReport = Report<PharmacyRow, PharmacyTotals>;

export interface ReportMap {
  revenue: RevenueReport;
  appointments: AppointmentsReport;
  patients: PatientsReport;
  pharmacy: PharmacyReport;
}

export const rowDay = (r: DailyRow) => r.date ?? r.day ?? "";

export const doctorOf = (r: AppointmentsRow) => ({
  id: r.doctor?.id ?? r.doctor_id ?? r.doctor_name ?? "",
  name: r.doctor?.full_name ?? r.doctor_name ?? "Unknown doctor",
});

export const medicineOf = (r: PharmacyRow) => {
  const name = r.medicine?.name ?? r.medicine_name ?? "Unknown medicine";
  const strength = r.medicine?.strength ?? r.strength ?? null;
  return {
    id: r.medicine?.id ?? r.medicine_id ?? name,
    name: strength ? `${name} ${strength}` : name,
  };
};

export const reportKeys = {
  all: ["reports"] as const,
  report: (name: ReportName, from: string, to: string) => ["reports", name, { from, to }] as const,
};

export function useReport<N extends ReportName>(name: N, from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: reportKeys.report(name, from, to),
    queryFn: ({ signal }) =>
      api.get<ReportMap[N]>(`/reports/${name}`, { date_from: from, date_to: to }, signal),
    enabled,
    // Keep the previous period on screen while a new one loads, but never another report.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === name ? prev : undefined),
    // Reports are fetched on demand, plus a refresh button (guide 9.1).
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}
