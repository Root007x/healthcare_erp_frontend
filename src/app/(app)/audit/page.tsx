import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditPage } from "@/features/audit/AuditPage";

export const metadata: Metadata = { title: "Audit log" };

export default function Page() {
  return (
    <Suspense>
      <AuditPage />
    </Suspense>
  );
}
