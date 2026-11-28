import type { Metadata } from "next";
import { Suspense } from "react";
import { DispenseLookupPage } from "@/features/pharmacy/DispenseLookupPage";

export const metadata: Metadata = { title: "Dispensing" };

export default function Page() {
  return (
    <Suspense>
      <DispenseLookupPage />
    </Suspense>
  );
}
