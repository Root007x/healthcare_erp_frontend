import type { Metadata } from "next";
import { Suspense } from "react";
import { BillingDeskPage } from "@/features/billing/BillingDeskPage";

export const metadata: Metadata = { title: "Billing desk" };

export default function Page() {
  return (
    <Suspense>
      <BillingDeskPage />
    </Suspense>
  );
}
