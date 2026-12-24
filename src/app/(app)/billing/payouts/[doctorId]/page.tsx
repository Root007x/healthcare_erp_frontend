import type { Metadata } from "next";
import { Suspense } from "react";
import { DoctorEarningsPage } from "@/features/payouts/DoctorEarningsPage";

export const metadata: Metadata = { title: "Doctor payouts" };

export default function Page() {
  return (
    <Suspense>
      <DoctorEarningsPage />
    </Suspense>
  );
}
