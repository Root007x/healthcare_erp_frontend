import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderDetailPage } from "@/features/purchasing/OrderDetailPage";

export const metadata: Metadata = { title: "Purchase order" };

export default function Page() {
  return (
    <Suspense>
      <OrderDetailPage />
    </Suspense>
  );
}
