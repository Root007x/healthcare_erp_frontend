import type { Metadata } from "next";
import { Suspense } from "react";
import { PayablesPage } from "@/features/purchasing/PayablesPage";

export const metadata: Metadata = { title: "Payables" };

export default function Page() {
  return (
    <Suspense>
      <PayablesPage />
    </Suspense>
  );
}
