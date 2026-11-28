import type { Metadata } from "next";
import { Suspense } from "react";
import { PatientChartPage } from "@/features/patients/PatientChartPage";

export const metadata: Metadata = { title: "Patient" };

export default function Page() {
  return (
    <Suspense>
      <PatientChartPage />
    </Suspense>
  );
}
