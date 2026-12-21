import type { Metadata } from "next";
import { Suspense } from "react";
import { SuppliersPage } from "@/features/purchasing/SuppliersPage";

export const metadata: Metadata = { title: "Suppliers" };

export default function Page() {
  return (
    <Suspense>
      <SuppliersPage />
    </Suspense>
  );
}
