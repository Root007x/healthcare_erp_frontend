"use client";

import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { PageHeader } from "@/components/ui";
import { UrgentFindingsPanel } from "@/features/imaging/UrgentFindingsPage";
import { AbnormalResultsPanel } from "@/features/lab/AbnormalResultsPage";
import { QueueBoard } from "./QueueBoard";

export function MyQueuePage() {
  return (
    <Guard doctor>
      <MyQueue />
    </Guard>
  );
}

function MyQueue() {
  const { doctorId, staff } = useAuth();
  if (!doctorId) return null;
  return (
    <>
      <PageHeader
        title="My queue"
        description={`${staff?.full_name ? `${staff.full_name}. ` : ""}Call patients in queue order. The board refreshes every few seconds.`}
      />
      <UrgentFindingsPanel />
      <AbnormalResultsPanel />
      <QueueBoard doctorId={doctorId} mode="doctor" />
    </>
  );
}
