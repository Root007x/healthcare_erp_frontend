import type { Metadata } from "next";
import { Suspense } from "react";
import { PayerDuesPage } from "@/features/payers/PayerDuesPage";

export const metadata: Metadata = { title: "Dues from insurers" };

export default function Page() {
  return (
    <Suspense>
      <PayerDuesPage />
    </Suspense>
  );
}
