import type { Metadata } from "next";
import { Suspense } from "react";
import { VaccinesPage } from "@/features/vaccinations/VaccinesPage";

export const metadata: Metadata = { title: "Vaccines" };

export default function Page() {
  return (
    <Suspense>
      <VaccinesPage />
    </Suspense>
  );
}
