"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./client";
import type { Appointment, Page } from "./types";
import { useAuth } from "@/auth/AuthProvider";
import { appointmentStatusLabel } from "@/lib/labels";
import { formatDay, formatTime } from "@/lib/time";

/** A patient's recent visits, newest first, to link an invoice, consent or vaccination to. */
export function usePatientVisits(patientId: string | undefined, enabled = true) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["appointments", "patient-visits", patientId ?? ""],
    queryFn: async ({ signal }) => {
      const page = await api.get<Page<Appointment>>("/appointments", { patient_id: patientId, limit: 30, offset: 0 }, signal);
      return [...page.items].sort((a, b) => (b.start_at ?? b.queue_date).localeCompare(a.start_at ?? a.queue_date));
    },
    enabled: enabled && !!patientId && can("appointments:read"),
  });
}

export function visitLabel(a: Appointment) {
  const when = a.start_at ? `${formatDay(a.queue_date)} ${formatTime(a.start_at)}` : formatDay(a.queue_date);
  return `${when} · ${a.doctor.full_name} · ${a.department.name} · ${appointmentStatusLabel[a.status]}`;
}
