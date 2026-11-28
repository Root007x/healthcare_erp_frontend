"use client";

import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { ScheduleView } from "./ScheduleView";

/** The signed-in doctor's own week and leave; editable only with schedules:manage. */
export function MySchedulePage() {
  const { doctorId } = useAuth();
  return <Guard doctor>{doctorId && <ScheduleView doctorId={doctorId} mine />}</Guard>;
}
