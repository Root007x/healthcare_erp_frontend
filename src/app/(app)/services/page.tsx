import type { Metadata } from "next";
import { Suspense } from "react";
import { ServicesPage } from "@/features/billing/ServicesPage";

export const metadata: Metadata = { title: "Price list" };

export default function Page() {
  return (
    <Suspense>
      <ServicesPage />
    </Suspense>
  );
}
