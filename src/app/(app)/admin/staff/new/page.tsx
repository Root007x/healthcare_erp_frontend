import type { Metadata } from "next";
import { Suspense } from "react";
import { StaffFormPage } from "@/features/admin/StaffFormPage";

export const metadata: Metadata = { title: "Add staff member" };

export default function Page() {
  return (
    <Suspense>
      <StaffFormPage />
    </Suspense>
  );
}
