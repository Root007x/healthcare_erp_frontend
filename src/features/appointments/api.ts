"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Appointment, AppointmentDetail, AppointmentStatus, Availability, Page, Patient } from "@/api/types";
import { invalidateReferrals } from "@/api/referrals";
import { setHospitalZone } from "@/lib/time";

/** Query parameters of GET /appointments (guide 3.4, 6.7). */
export type AppointmentFilters = {
  date?: string;
  doctor_id?: string;
  status?: AppointmentStatus;
  patient_id?: string;
  offset?: number;
  limit?: number;
};

export const appointmentKeys = {
  all: ["appointments"] as const,
  lists: () => ["appointments", "list"] as const,
  list: (filters: AppointmentFilters) => ["appointments", "list", filters] as const,
  detail: (id: string) => ["appointments", "detail", id] as const,
  availabilityAll: () => ["appointments", "availability"] as const,
  availability: (doctorId: string, date: string, departmentId: string | null) =>
    ["appointments", "availability", { doctorId, date, departmentId }] as const,
};

/** Drops empty values so the query key stays stable and the URL clean. */
function clean(filters: AppointmentFilters): AppointmentFilters {
  return Object.fromEntries(
    Object.entries(filters).filter(([, v]) => v !== undefined && v !== null && v !== ""),
  ) as AppointmentFilters;
}

export function useAppointments(
  filters: AppointmentFilters,
  opts: { enabled?: boolean; refetchInterval?: number | false; keepPrevious?: boolean } = {},
) {
  const f = clean(filters);
  return useQuery({
    queryKey: appointmentKeys.list(f),
    queryFn: ({ signal }) => api.get<Page<Appointment>>("/appointments", f, signal),
    enabled: opts.enabled ?? true,
    refetchInterval: opts.refetchInterval ?? false,
    placeholderData: opts.keepPrevious ? (prev) => prev : undefined,
  });
}

/** `GET /appointments/{id}`: the only read that carries the trail (`events`). */
export function useAppointment(id: string | null | undefined) {
  return useQuery({
    queryKey: appointmentKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.get<AppointmentDetail>(`/appointments/${id}`, undefined, signal),
    enabled: !!id,
  });
}

/** Free slots for one doctor on one hospital day (guide 3.3). Reports the hospital zone. */
export function useAvailability(doctorId: string | null, date: string | null, departmentId: string | null) {
  return useQuery({
    queryKey: appointmentKeys.availability(doctorId ?? "", date ?? "", departmentId),
    queryFn: async ({ signal }) => {
      const res = await api.get<Availability>(
        `/doctors/${doctorId}/availability`,
        { date, department_id: departmentId || undefined },
        signal,
      );
      setHospitalZone(res.timezone);
      return res;
    },
    enabled: !!doctorId && !!date,
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  });
}

/** Patient search for pickers: only runs once something is typed. */
export function usePatientLookup(search: string, limit = 8) {
  return useQuery({
    queryKey: ["patients", "list", { search, offset: 0, limit }],
    queryFn: ({ signal }) => api.get<Page<Patient>>("/patients", { search, offset: 0, limit }, signal),
    enabled: search.length > 0,
    placeholderData: (prev) => prev,
  });
}

/**
 * After any appointment change: the lists, details, every doctor's queue and the
 * dashboard depend on it (guide 9.2), and so do follow-up and referral states. Availability is under "appointments" too.
 */
export function invalidateFrontDesk(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: appointmentKeys.all }),
    qc.invalidateQueries({ queryKey: ["queue"] }),
    qc.invalidateQueries({ queryKey: ["clinical", "appointment"] }),
    qc.invalidateQueries({ queryKey: ["dashboard"] }),
    invalidateReferrals(qc),
  ]);
}
