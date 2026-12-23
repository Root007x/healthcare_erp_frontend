import type { Metadata } from "next";
import { Suspense } from "react";
import { AdmitPage } from "@/features/inpatient/AdmitPage";

export const metadata: Metadata = { title: "Admit a patient" };

export default function Page() {
  return (
    <Suspense>
      <AdmitPage />
    </Suspense>
  );
}
