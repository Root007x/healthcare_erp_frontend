import type { Metadata } from "next";
import { Suspense } from "react";
import { TemplatesPage } from "@/features/clinical/TemplatesPage";

export const metadata: Metadata = { title: "My prescription templates" };

export default function Page() {
  return (
    <Suspense>
      <TemplatesPage />
    </Suspense>
  );
}
