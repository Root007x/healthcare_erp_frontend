"use client";

import { useParams } from "next/navigation";
import { useAuth } from "@/auth/AuthProvider";
import { ButtonLink, EmptyState } from "@/components/ui";
import { ScheduleView } from "./ScheduleView";

export { ScheduleView };

/**
 * /doctors/[doctorId]/schedule: readable with schedules:read, or by the doctor themself
 * (guide 5.3, "Being the doctor"). Guard's `all` can't express the "or", so check here.
 */
export function DoctorSchedulePage() {
  const { doctorId } = useParams<{ doctorId: string }>();
  const { can, doctorId: myDoctorId } = useAuth();
  const allowed = can("schedules:read") || myDoctorId === doctorId;
  if (!allowed) {
    return (
      <EmptyState
        title="You don't have access to this page"
        action={<ButtonLink href="/">Go to your start page</ButtonLink>}
      >
        A doctor&apos;s schedule needs the permission schedules:read, unless it&apos;s your own. Ask an administrator if
        you need it.
      </EmptyState>
    );
  }
  return <ScheduleView doctorId={doctorId} mine={myDoctorId === doctorId} />;
}
