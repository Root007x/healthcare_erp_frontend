import type { Metadata } from "next";
import { Suspense } from "react";
import { PaymentDetailPage } from "@/features/billing/PaymentDetailPage";

export const metadata: Metadata = { title: "Payment" };

export default function Page() {
  return (
    <Suspense>
      <PaymentDetailPage />
    </Suspense>
  );
}
