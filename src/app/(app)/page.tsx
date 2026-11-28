import type { Metadata } from "next";
import { Suspense } from "react";
import { HomeRedirect } from "@/features/home/HomeRedirect";

export const metadata: Metadata = { title: "Home" };

export default function Page() {
  return (
    <Suspense>
      <HomeRedirect />
    </Suspense>
  );
}
