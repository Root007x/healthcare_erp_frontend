import type { Metadata } from "next";
import { Suspense } from "react";
import { WardsPage } from "@/features/inpatient/WardsPage";

export const metadata: Metadata = { title: "Wards and beds" };

export default function Page() {
  return (
    <Suspense>
      <WardsPage />
    </Suspense>
  );
}
