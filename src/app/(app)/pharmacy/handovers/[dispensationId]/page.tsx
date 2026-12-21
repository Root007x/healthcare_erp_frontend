import type { Metadata } from "next";
import { Suspense } from "react";
import { HandoverPage } from "@/features/pharmacy/HandoverPage";

export const metadata: Metadata = { title: "Handover" };

export default function Page() {
  return (
    <Suspense>
      <HandoverPage />
    </Suspense>
  );
}
