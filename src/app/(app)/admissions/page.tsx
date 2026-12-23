import type { Metadata } from "next";
import { Suspense } from "react";
import { AdmissionsPage } from "@/features/inpatient/AdmissionsPage";

export const metadata: Metadata = { title: "Admissions" };

export default function Page() {
  return (
    <Suspense>
      <AdmissionsPage />
    </Suspense>
  );
}
