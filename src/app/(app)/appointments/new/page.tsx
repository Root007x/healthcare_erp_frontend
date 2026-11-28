import type { Metadata } from "next";
import { Suspense } from "react";
import { BookAppointmentPage } from "@/features/appointments/BookAppointmentPage";

export const metadata: Metadata = { title: "Book appointment" };

export default function Page() {
  return (
    <Suspense>
      <BookAppointmentPage />
    </Suspense>
  );
}
