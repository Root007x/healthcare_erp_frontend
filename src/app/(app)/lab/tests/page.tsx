import type { Metadata } from "next";
import { Suspense } from "react";
import { LabTestsPage } from "@/features/lab/LabTestsPage";

export const metadata: Metadata = { title: "Lab tests" };

export default function Page() {
  return (
    <Suspense>
      <LabTestsPage />
    </Suspense>
  );
}
