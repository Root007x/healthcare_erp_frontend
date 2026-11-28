import type { Metadata } from "next";
import { Suspense } from "react";
import { MySchedulePage } from "@/features/schedules/MySchedulePage";

export const metadata: Metadata = { title: "My schedule" };

export default function Page() {
  return (
    <Suspense>
      <MySchedulePage />
    </Suspense>
  );
}
