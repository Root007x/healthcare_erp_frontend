import type { Metadata } from "next";
import { Suspense } from "react";
import { SetPasswordPage } from "@/features/auth/SetPasswordPage";

export const metadata: Metadata = { title: "Set up your account" };

export default function Page() {
  return (
    <Suspense>
      <SetPasswordPage mode="invite" />
    </Suspense>
  );
}
