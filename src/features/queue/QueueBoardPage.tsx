"use client";

import { useDoctors } from "@/api/lookups";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { EmptyState, ErrorNotice, Field, Notice, PageHeader, Select } from "@/components/ui";
import { useSearchParamState } from "@/lib/hooks";
import { QueueBoard } from "./QueueBoard";

export function QueueBoardPage() {
  return (
    <Guard all={["appointments:read"]}>
      <DeskBoard />
    </Guard>
  );
}

function DeskBoard() {
  const { can, doctorId: myDoctorId } = useAuth();
  const [doctor, setDoctor] = useSearchParamState("doctor");
  const doctors = useDoctors();
  const list = doctors.data ?? [];
  // One doctor, or a doctor looking at the board: no need to choose first.
  const effective = doctor || (list.length === 1 ? list[0].id : "") || myDoctorId || "";
  const chosen = list.find((d) => d.id === effective);

  return (
    <>
      <PageHeader
        title="Queue board"
        description="Today's queue for one doctor, in queue order. It refreshes every few seconds."
        actions={
          can("staff:read") ? (
            <Field label="Doctor" htmlFor="queue-doctor" sx={{ width: { xs: "100%", sm: "288px" } }}>
              <Select id="queue-doctor" value={effective} onChange={(e) => setDoctor(e.target.value)}>
                <option value="" disabled>
                  Choose a doctor
                </option>
                {effective && !chosen && !doctors.isPending && <option value={effective}>Selected doctor</option>}
                {list.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : undefined
        }
      />

      {doctors.error && <ErrorNotice error={doctors.error} onRetry={() => doctors.refetch()} compact sx={{ mb: 2 }} />}
      {!can("staff:read") && !effective && (
        <Notice tone="caution" sx={{ mb: 2 }}>
          Choosing a doctor needs the permission staff:read. Ask an administrator, or open a link to a doctor&apos;s
          board.
        </Notice>
      )}

      {effective ? (
        <QueueBoard key={effective} doctorId={effective} mode="desk" />
      ) : (
        <EmptyState title="Choose a doctor">
          Their queue for today appears here: who is with them, who is waiting, and who is still to arrive.
        </EmptyState>
      )}
    </>
  );
}
