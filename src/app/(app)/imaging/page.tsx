import type { Metadata } from "next";
import { Suspense } from "react";
import { ImagingWorklistPage } from "@/features/imaging/ImagingWorklistPage";

export const metadata: Metadata = { title: "Imaging worklist" };

export default function Page() {
  return (
    <Suspense>
      <ImagingWorklistPage />
    </Suspense>
  );
}
