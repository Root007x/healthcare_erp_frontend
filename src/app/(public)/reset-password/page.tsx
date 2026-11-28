import type { Metadata } from "next";
import { Suspense } from "react";
import { SetPasswordPage } from "@/features/auth/SetPasswordPage";

export const metadata: Metadata = { title: "Choose a new password" };

export default function Page() {
  return (
    <Suspense>
      <SetPasswordPage mode="reset" />
    </Suspense>
  );
}
