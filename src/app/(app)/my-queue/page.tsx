import type { Metadata } from "next";
import { Suspense } from "react";
import { MyQueuePage } from "@/features/queue/MyQueuePage";

export const metadata: Metadata = { title: "My queue" };

export default function Page() {
  return (
    <Suspense>
      <MyQueuePage />
    </Suspense>
  );
}
