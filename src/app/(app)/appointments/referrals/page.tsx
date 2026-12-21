import type { Metadata } from "next";
import { Suspense } from "react";
import { ReferralsPage } from "@/features/referrals/ReferralsPage";

export const metadata: Metadata = { title: "Referrals" };

export default function Page() {
  return (
    <Suspense>
      <ReferralsPage />
    </Suspense>
  );
}
