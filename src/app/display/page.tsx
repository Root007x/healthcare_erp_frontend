import type { Metadata } from "next";
import { Suspense } from "react";
import { QueueDisplayPage } from "@/features/display/QueueDisplayPage";

export const metadata: Metadata = { title: "Waiting room" };

/** Outside the signed-in shell: a waiting-room screen holds no staff session (guide 3.4). */
export default function Page() {
  return (
    <Suspense>
      <QueueDisplayPage />
    </Suspense>
  );
}
