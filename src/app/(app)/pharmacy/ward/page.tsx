import type { Metadata } from "next";
import { Suspense } from "react";
import { WardSupplyPage } from "@/features/pharmacy/WardSupplyPage";

export const metadata: Metadata = { title: "Ward supply" };

export default function Page() {
  return (
    <Suspense>
      <WardSupplyPage />
    </Suspense>
  );
}
