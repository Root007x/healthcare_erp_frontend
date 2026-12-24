import type { Metadata } from "next";
import { Suspense } from "react";
import { ClaimPage } from "@/features/payers/ClaimPage";

export const metadata: Metadata = { title: "Claim" };

export default function Page() {
  return (
    <Suspense>
      <ClaimPage />
    </Suspense>
  );
}
