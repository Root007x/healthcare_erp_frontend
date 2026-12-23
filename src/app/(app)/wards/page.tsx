import type { Metadata } from "next";
import { Suspense } from "react";
import { BedBoardPage } from "@/features/inpatient/BedBoardPage";

export const metadata: Metadata = { title: "Bed board" };

export default function Page() {
  return (
    <Suspense>
      <BedBoardPage />
    </Suspense>
  );
}
