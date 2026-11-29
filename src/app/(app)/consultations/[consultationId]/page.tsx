import type { Metadata } from "next";
import { Suspense } from "react";
import { ConsultationRedirect } from "@/features/clinical/ConsultationRedirect";

export const metadata: Metadata = { title: "Consultation" };

export default function Page() {
  return (
    <Suspense>
      <ConsultationRedirect />
    </Suspense>
  );
}
