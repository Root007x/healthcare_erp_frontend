import type { Metadata } from "next";
import { Suspense } from "react";
import { CreditNotesPage } from "@/features/billing/CreditNotesPage";

export const metadata: Metadata = { title: "Credit notes" };

export default function Page() {
  return (
    <Suspense>
      <CreditNotesPage />
    </Suspense>
  );
}
