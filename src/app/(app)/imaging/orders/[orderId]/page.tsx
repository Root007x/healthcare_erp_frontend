import type { Metadata } from "next";
import { Suspense } from "react";
import { ImagingOrderPage } from "@/features/imaging/ImagingOrderPage";

export const metadata: Metadata = { title: "Imaging order" };

export default function Page() {
  return (
    <Suspense>
      <ImagingOrderPage />
    </Suspense>
  );
}
