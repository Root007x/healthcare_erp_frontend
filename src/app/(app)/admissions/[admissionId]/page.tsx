import type { Metadata } from "next";
import { Suspense } from "react";
import { StayPage } from "@/features/inpatient/StayPage";

export const metadata: Metadata = { title: "Hospital stay" };

export default function Page() {
  return (
    <Suspense>
      <StayPage />
    </Suspense>
  );
}
