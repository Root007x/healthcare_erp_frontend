import type { Metadata } from "next";
import { Suspense } from "react";
import { StaffDetailPage } from "@/features/admin/StaffDetailPage";

export const metadata: Metadata = { title: "Staff member" };

export default function Page() {
  return (
    <Suspense>
      <StaffDetailPage />
    </Suspense>
  );
}
