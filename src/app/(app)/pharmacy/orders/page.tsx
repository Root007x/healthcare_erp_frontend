import type { Metadata } from "next";
import { Suspense } from "react";
import { PurchaseOrdersPage } from "@/features/purchasing/PurchaseOrdersPage";

export const metadata: Metadata = { title: "Purchase orders" };

export default function Page() {
  return (
    <Suspense>
      <PurchaseOrdersPage />
    </Suspense>
  );
}
