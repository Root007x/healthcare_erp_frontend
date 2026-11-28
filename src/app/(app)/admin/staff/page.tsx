import type { Metadata } from "next";
import { Suspense } from "react";
import { StaffPage } from "@/features/admin/StaffPage";

export const metadata: Metadata = { title: "Staff register" };

export default function Page() {
  return (
    <Suspense>
      <StaffPage />
    </Suspense>
  );
}
