import type { Metadata } from "next";
import { Suspense } from "react";
import { ConsultationPage } from "@/features/clinical/ConsultationPage";

export const metadata: Metadata = { title: "Consultation" };

export default function Page() {
  return (
    <Suspense>
      <ConsultationPage />
    </Suspense>
  );
}
