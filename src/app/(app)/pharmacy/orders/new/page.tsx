import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderEditorPage } from "@/features/purchasing/OrderEditorPage";

export const metadata: Metadata = { title: "New purchase order" };

export default function Page() {
  return (
    <Suspense>
      <OrderEditorPage />
    </Suspense>
  );
}
