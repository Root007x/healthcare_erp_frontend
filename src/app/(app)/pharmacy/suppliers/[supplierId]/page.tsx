import type { Metadata } from "next";
import { Suspense } from "react";
import { SupplierPage } from "@/features/purchasing/SupplierPage";

export const metadata: Metadata = { title: "Supplier" };

export default function Page() {
  return (
    <Suspense>
      <SupplierPage />
    </Suspense>
  );
}
