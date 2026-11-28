import type { Metadata } from "next";
import { Suspense } from "react";
import { DepartmentsPage } from "@/features/admin/DepartmentsPage";

export const metadata: Metadata = { title: "Departments" };

export default function Page() {
  return (
    <Suspense>
      <DepartmentsPage />
    </Suspense>
  );
}
