import type { Metadata } from "next";
import { Suspense } from "react";
import { UrgentFindingsPage } from "@/features/imaging/UrgentFindingsPage";

export const metadata: Metadata = { title: "Urgent imaging findings" };

export default function Page() {
  return (
    <Suspense>
      <UrgentFindingsPage />
    </Suspense>
  );
}
