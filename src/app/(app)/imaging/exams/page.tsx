import type { Metadata } from "next";
import { Suspense } from "react";
import { ImagingExamsPage } from "@/features/imaging/ImagingExamsPage";

export const metadata: Metadata = { title: "Imaging exams" };

export default function Page() {
  return (
    <Suspense>
      <ImagingExamsPage />
    </Suspense>
  );
}
