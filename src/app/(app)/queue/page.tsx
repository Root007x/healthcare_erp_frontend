import type { Metadata } from "next";
import { Suspense } from "react";
import { QueueBoardPage } from "@/features/queue/QueueBoardPage";

export const metadata: Metadata = { title: "Queue board" };

export default function Page() {
  return (
    <Suspense>
      <QueueBoardPage />
    </Suspense>
  );
}
