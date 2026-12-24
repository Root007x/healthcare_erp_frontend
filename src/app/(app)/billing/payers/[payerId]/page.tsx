import type { Metadata } from "next";
import { Suspense } from "react";
import { PayerPage } from "@/features/payers/PayerPage";

export const metadata: Metadata = { title: "Insurer or company" };

export default function Page() {
  return (
    <Suspense>
      <PayerPage />
    </Suspense>
  );
}
