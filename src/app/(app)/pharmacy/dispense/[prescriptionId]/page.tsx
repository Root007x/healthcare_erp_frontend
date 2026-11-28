import type { Metadata } from "next";
import { Suspense } from "react";
import { DispensePage } from "@/features/pharmacy/DispensePage";

export const metadata: Metadata = { title: "Dispense" };

export default function Page() {
  return (
    <Suspense>
      <DispensePage />
    </Suspense>
  );
}
