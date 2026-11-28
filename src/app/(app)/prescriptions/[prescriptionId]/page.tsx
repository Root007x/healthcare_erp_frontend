import type { Metadata } from "next";
import { Suspense } from "react";
import { PrescriptionPage } from "@/features/clinical/PrescriptionPage";

export const metadata: Metadata = { title: "Prescription" };

export default function Page() {
  return (
    <Suspense>
      <PrescriptionPage />
    </Suspense>
  );
}
