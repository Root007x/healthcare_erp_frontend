import type { Metadata } from "next";
import { Suspense } from "react";
import { CashShiftPage } from "@/features/cash-shifts/CashShiftPage";

export const metadata: Metadata = { title: "Cash shift" };

export default function Page() {
  return (
    <Suspense>
      <CashShiftPage />
    </Suspense>
  );
}
