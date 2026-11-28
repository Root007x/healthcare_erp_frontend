import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotPasswordPage } from "@/features/auth/ForgotPasswordPage";

export const metadata: Metadata = { title: "Reset password" };

export default function Page() {
  return (
    <Suspense>
      <ForgotPasswordPage />
    </Suspense>
  );
}
