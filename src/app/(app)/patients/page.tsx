import type { Metadata } from "next";
import { Suspense } from "react";
import { PatientsPage } from "@/features/patients/PatientsPage";

export const metadata: Metadata = { title: "Patients" };

export default function Page() {
  return (
    <Suspense>
      <PatientsPage />
    </Suspense>
  );
}
