import type { Metadata } from "next";
import { Suspense } from "react";
import { PatientFormPage } from "@/features/patients/PatientFormPage";

export const metadata: Metadata = { title: "Register patient" };

export default function Page() {
  return (
    <Suspense>
      <PatientFormPage />
    </Suspense>
  );
}
