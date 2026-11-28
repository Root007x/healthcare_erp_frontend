import type { Metadata } from "next";
import { Suspense } from "react";
import { BatchDetailPage } from "@/features/pharmacy/BatchDetailPage";

export const metadata: Metadata = { title: "Batch" };

export default function Page() {
  return (
    <Suspense>
      <BatchDetailPage />
    </Suspense>
  );
}
