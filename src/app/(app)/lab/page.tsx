import type { Metadata } from "next";
import { Suspense } from "react";
import { LabWorklistPage } from "@/features/lab/LabWorklistPage";

export const metadata: Metadata = { title: "Lab worklist" };

export default function Page() {
  return (
    <Suspense>
      <LabWorklistPage />
    </Suspense>
  );
}
