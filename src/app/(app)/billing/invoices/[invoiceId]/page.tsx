import type { Metadata } from "next";
import { Suspense } from "react";
import { InvoiceDetailPage } from "@/features/billing/InvoiceDetailPage";

export const metadata: Metadata = { title: "Invoice" };

export default function Page() {
  return (
    <Suspense>
      <InvoiceDetailPage />
    </Suspense>
  );
}
