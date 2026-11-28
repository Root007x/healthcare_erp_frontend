import type { Metadata } from "next";
import { Suspense } from "react";
import { RoleEditorPage } from "@/features/admin/RoleEditorPage";

export const metadata: Metadata = { title: "Role" };

export default function Page() {
  return (
    <Suspense>
      <RoleEditorPage />
    </Suspense>
  );
}
