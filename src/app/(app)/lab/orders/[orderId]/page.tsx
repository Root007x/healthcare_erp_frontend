import type { Metadata } from "next";
import { Suspense } from "react";
import { LabOrderPage } from "@/features/lab/LabOrderPage";

export const metadata: Metadata = { title: "Lab order" };

export default function Page() {
  return (
    <Suspense>
      <LabOrderPage />
    </Suspense>
  );
}
