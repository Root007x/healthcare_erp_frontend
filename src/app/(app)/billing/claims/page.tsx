import type { Metadata } from "next";
import { Suspense } from "react";
import { ClaimsPage } from "@/features/payers/ClaimsPage";

export const metadata: Metadata = { title: "Claims" };

export default function Page() {
  return (
    <Suspense>
      <ClaimsPage />
    </Suspense>
  );
}
