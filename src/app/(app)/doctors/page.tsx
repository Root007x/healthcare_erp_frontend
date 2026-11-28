import type { Metadata } from "next";
import { Suspense } from "react";
import { DoctorsPage } from "@/features/doctors/DoctorsPage";

export const metadata: Metadata = { title: "Doctors" };

export default function Page() {
  return (
    <Suspense>
      <DoctorsPage />
    </Suspense>
  );
}
