import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterPage } from "@/features/auth/RegisterPage";

export const metadata: Metadata = { title: "Create an account" };

export default function Page() {
  return (
    <Suspense>
      <RegisterPage />
    </Suspense>
  );
}
