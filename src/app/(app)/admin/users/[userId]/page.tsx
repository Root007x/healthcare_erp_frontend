import type { Metadata } from "next";
import { Suspense } from "react";
import { UserDetailPage } from "@/features/admin/UserDetailPage";

export const metadata: Metadata = { title: "Account" };

export default function Page() {
  return (
    <Suspense>
      <UserDetailPage />
    </Suspense>
  );
}
