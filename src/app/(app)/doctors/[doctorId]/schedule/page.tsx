import type { Metadata } from "next";
import { Suspense } from "react";
import { DoctorSchedulePage } from "@/features/schedules/DoctorSchedulePage";

export const metadata: Metadata = { title: "Schedule and leave" };

export default function Page() {
  return (
    <Suspense>
      <DoctorSchedulePage />
    </Suspense>
  );
}
