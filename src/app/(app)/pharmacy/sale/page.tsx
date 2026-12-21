import type { Metadata } from "next";
import { Suspense } from "react";
import { CounterSalePage } from "@/features/pharmacy/CounterSalePage";

export const metadata: Metadata = { title: "Counter sale" };

export default function Page() {
  return (
    <Suspense>
      <CounterSalePage />
    </Suspense>
  );
}
