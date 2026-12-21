import type { Metadata } from "next";
import { Suspense } from "react";
import { DuesPage } from "@/features/billing/DuesPage";

export const metadata: Metadata = { title: "Dues" };

export default function Page() {
  return (
    <Suspense>
      <DuesPage />
    </Suspense>
  );
}
