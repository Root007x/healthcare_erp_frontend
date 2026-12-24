import type { Metadata } from "next";
import { Suspense } from "react";
import { MyEarningsPage } from "@/features/payouts/DoctorEarningsPage";

export const metadata: Metadata = { title: "My earnings" };

export default function Page() {
  return (
    <Suspense>
      <MyEarningsPage />
    </Suspense>
  );
}
