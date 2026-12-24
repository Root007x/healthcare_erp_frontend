import type { Metadata } from "next";
import { Suspense } from "react";
import { PayersPage } from "@/features/payers/PayersPage";

export const metadata: Metadata = { title: "Insurers and companies" };

export default function Page() {
  return (
    <Suspense>
      <PayersPage />
    </Suspense>
  );
}
