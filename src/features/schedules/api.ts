"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useDepartments } from "@/api/lookups";
import type { Appointment, DepartmentRef, Leave, Schedule, Staff } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { fetchAllPages } from "@/api/paging";
import { getHospitalZone, setHospitalZone } from "@/lib/time";

export const scheduleKeys = {
  schedule: (doctorId: string) => ["schedules", doctorId] as const,
  leavesOf: (doctorId: string) => ["leaves", doctorId] as const,
  leaves: (doctorId: string, includePast: boolean) => ["leaves", doctorId, { includePast }] as const,
  upcoming: (doctorId: string) => ["appointments", "doctor-upcoming", doctorId] as const,
};

export function useSchedule(doctorId: string) {
  return useQuery({
    queryKey: scheduleKeys.schedule(doctorId),
    queryFn: async ({ signal }) => {
      const s = await api.get<Schedule>(`/doctors/${doctorId}/schedule`, undefined, signal);
      // Schedule times are wall-clock times in this zone (guide 6.9).
      setHospitalZone(s.timezone);
      return s;
    },
  });
}

export function useLeaves(doctorId: string, includePast: boolean) {
  return useQuery({
    queryKey: scheduleKeys.leaves(doctorId, includePast),
    queryFn: ({ signal }) =>
      api.get<Leave[]>(`/doctors/${doctorId}/leaves`, { include_past: includePast || undefined }, signal),
    placeholderData: (prev) => prev,
  });
}

/**
 * The doctor's booked appointments from today on (guide 11.1): replacing the week doesn't
 * move them, so they're listed before saving. Filters on status and day client-side.
 */
export function useUpcomingAppointments(doctorId: string, today: string, enabled: boolean) {
  const { can } = useAuth();
  return useQuery({
    queryKey: [...scheduleKeys.upcoming(doctorId), today],
    queryFn: async ({ signal }) => {
      const all = await fetchAllPages<Appointment>("/appointments", { doctor_id: doctorId, status: "scheduled" }, signal);
      return all
        .filter((a) => a.status === "scheduled" && a.queue_date >= today)
        .sort((a, b) => a.queue_date.localeCompare(b.queue_date) || (a.start_at ?? "").localeCompare(b.start_at ?? ""));
    },
    enabled: enabled && can("appointments:read"),
    staleTime: 30_000,
  });
}

export interface DoctorInfo {
  name: string | null;
  isActive: boolean | null;
  /** Active practice departments, or null when they can't be read. */
  practiceDepartments: DepartmentRef[] | null;
}

/**
 * Who the doctor is and where they practise: from the user's own staff record when it's
 * them, otherwise GET /staff/{id} (staff:read). Practice departments are narrowed to
 * active ones when the department list is readable.
 */
export function useDoctorInfo(doctorId: string) {
  const { staff: myStaff, can } = useAuth();
  const isSelf = myStaff?.id === doctorId;
  const record = useQuery({
    queryKey: ["staff", "detail", doctorId],
    queryFn: ({ signal }) => api.get<Staff>(`/staff/${doctorId}`, undefined, signal),
    enabled: !isSelf && can("staff:read"),
  });
  const activeDepartments = useDepartments();
  const staff = isSelf ? myStaff : record.data;

  let practice: DepartmentRef[] | null = staff?.doctor?.departments ?? null;
  if (practice && activeDepartments.data) {
    const active = new Set(activeDepartments.data.map((d) => d.id));
    practice = practice.filter((d) => active.has(d.id));
  }
  const info: DoctorInfo = {
    name: staff?.full_name ?? null,
    isActive: staff ? staff.is_active : null,
    practiceDepartments: practice,
  };
  return { info, loading: !isSelf && can("staff:read") && record.isPending, error: record.error };
}

/* ------------------------------------------------------------- time math */

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** "09:00:00" or "09:00" to "09:00". */
export const hhmm = (t: string) => t.slice(0, 5);

/** ISO weekday (1 = Monday ... 7 = Sunday) of a hospital day. */
export function weekdayOf(day: string): number {
  const d = new Date(day + "T00:00:00Z").getUTCDay();
  return d === 0 ? 7 : d;
}

/** Wall-clock "HH:MM" of an instant in the hospital zone. */
export function wallTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: getHospitalZone(),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("hour")}:${get("minute")}`;
}
