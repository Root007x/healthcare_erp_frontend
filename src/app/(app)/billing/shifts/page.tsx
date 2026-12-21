import type { Metadata } from "next";
import { Suspense } from "react";
import { CashShiftsPage } from "@/features/cash-shifts/CashShiftsPage";

export const metadata: Metadata = { title: "Cash shifts" };

export default function Page() {
  return (
    <Suspense>
      <CashShiftsPage />
    </Suspense>
  );
}
