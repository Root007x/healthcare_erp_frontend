import type { Metadata } from "next";
import { Suspense } from "react";
import { AbnormalResultsPage } from "@/features/lab/AbnormalResultsPage";

export const metadata: Metadata = { title: "Abnormal lab results" };

export default function Page() {
  return (
    <Suspense>
      <AbnormalResultsPage />
    </Suspense>
  );
}
