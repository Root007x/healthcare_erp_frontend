import type { Metadata } from "next";
import { Suspense } from "react";
import { MedicinesPage } from "@/features/pharmacy/MedicinesPage";

export const metadata: Metadata = { title: "Medicines" };

export default function Page() {
  return (
    <Suspense>
      <MedicinesPage />
    </Suspense>
  );
}
