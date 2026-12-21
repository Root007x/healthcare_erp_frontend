"use client";

import { useState } from "react";
import type { SmsMessage } from "@/api/types";
import {
  DateTimeText,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  Pagination,
  Section,
  StatusMark,
  type Tone,
} from "@/components/ui";
import { smsKindLabel, smsStatusLabel } from "@/lib/labels";
import { usePatientTexts } from "./api";
import Box from "@mui/material/Box";

const LIMIT = 10;

const statusTone: Record<SmsMessage["status"], Tone> = { sent: "calm", pending: "neutral", failed: "alert" };

/**
 * The reminders the server texted the patient (guide 3.2), newest first. A failed one
 * with `retry_at` is tried again then; without it, it failed for good.
 */
export function PatientTexts({ patientId }: { patientId: string }) {
  const [offset, setOffset] = useState(0);
  const { data, error, refetch, isPlaceholderData } = usePatientTexts(patientId, offset, LIMIT);
  return (
    <Section title="Texts sent" description="Reminders the hospital's system texts on its own.">
      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : !data ? (
        <LoadingBlock label="Loading texts" />
      ) : data.total === 0 ? (
        <EmptyState title="No texts sent">
          Appointment and follow-up reminders and report notices show here once sent.
        </EmptyState>
      ) : (
        <>
          <Box
            component="ul"
            sx={{
              m: 0,
              p: 0,
              listStyle: "none",
              opacity: isPlaceholderData ? 0.6 : 1,
              "& > li + li": { mt: 1.5, pt: 1.5, borderTop: 1, borderColor: "divider" },
            }}
          >
            {data.items.map((m) => (
              <li key={m.id}>
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
                  <StatusMark tone={statusTone[m.status]}>{smsStatusLabel[m.status]}</StatusMark>
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    {smsKindLabel[m.kind]}
                  </Box>
                  <Box component="span" sx={{ typography: "caption", color: "text.muted" }}>
                    <DateTimeText iso={m.sent_at ?? m.created_at} /> to {m.phone}
                  </Box>
                </Box>
                <Box sx={{ mt: 0.5, typography: "body2", color: "text.secondary" }}>{m.text}</Box>
                {m.status === "failed" && (
                  <Box sx={{ mt: 0.5, typography: "body2", color: m.retry_at ? "text.secondary" : "error.main" }}>
                    {m.error ?? "Not delivered"} after {m.attempts} attempt{m.attempts === 1 ? "" : "s"}.{" "}
                    {m.retry_at ? (
                      <>
                        Will retry at <DateTimeText iso={m.retry_at} />, if still due.
                      </>
                    ) : (
                      "It won't be tried again: if it mattered, phone the patient."
                    )}
                  </Box>
                )}
              </li>
            ))}
          </Box>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="texts" />
        </>
      )}
    </Section>
  );
}
