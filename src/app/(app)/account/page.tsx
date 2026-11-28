import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountPage } from "@/features/account/AccountPage";

export const metadata: Metadata = { title: "My account" };

export default function Page() {
  return (
    <Suspense>
      <AccountPage />
    </Suspense>
  );
}
