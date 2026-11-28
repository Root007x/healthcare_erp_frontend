import type { Metadata } from "next";
import { Suspense } from "react";
import { RolesPage } from "@/features/admin/RolesPage";

export const metadata: Metadata = { title: "Roles" };

export default function Page() {
  return (
    <Suspense>
      <RolesPage />
    </Suspense>
  );
}
