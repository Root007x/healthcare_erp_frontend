import type { Metadata } from "next";
import { Suspense } from "react";
import { PayoutDoctorsPage } from "@/features/payouts/PayoutDoctorsPage";

export const metadata: Metadata = { title: "Doctor payouts" };

export default function Page() {
  return (
    <Suspense>
      <PayoutDoctorsPage />
    </Suspense>
  );
}
