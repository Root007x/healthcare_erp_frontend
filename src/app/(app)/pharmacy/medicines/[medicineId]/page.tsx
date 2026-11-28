import type { Metadata } from "next";
import { Suspense } from "react";
import { MedicineDetailPage } from "@/features/pharmacy/MedicineDetailPage";

export const metadata: Metadata = { title: "Medicine" };

export default function Page() {
  return (
    <Suspense>
      <MedicineDetailPage />
    </Suspense>
  );
}
