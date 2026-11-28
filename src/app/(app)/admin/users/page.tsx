import type { Metadata } from "next";
import { Suspense } from "react";
import { UsersPage } from "@/features/admin/UsersPage";

export const metadata: Metadata = { title: "Accounts" };

export default function Page() {
  return (
    <Suspense>
      <UsersPage />
    </Suspense>
  );
}
