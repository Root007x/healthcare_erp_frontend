"use client";

import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { PageHeader } from "@/components/ui";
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
      <QueueBoard doctorId={doctorId} mode="doctor" />
    </>
  );
}
