"use client";

import { useEffect, useRef } from "react";
import type { Queue } from "@/api/types";
import { byNumber } from "./order";

/**
 * Polite announcements for screen reader users when the queue changes under them:
 * who was called in, who joined. Written straight into the live region.
 */
export function useQueueAnnouncer(data: Queue | undefined) {
  const liveRef = useRef<HTMLDivElement>(null);
  const prev = useRef<Queue | null>(null);
  useEffect(() => {
    if (!data) return;
    const before = prev.current;
    prev.current = data;
    if (!before || before.doctor.id !== data.doctor.id || before.date !== data.date) return;
    const parts: string[] = [];
    const cur = data.in_consultation;
    if (cur && cur.id !== before.in_consultation?.id) {
      parts.push(`Queue number ${cur.queue_number}, ${cur.patient.full_name}, is now with the doctor.`);
    } else if (!cur && before.in_consultation) {
      parts.push("Nobody is with the doctor now.");
    }
    const had = new Set(before.waiting.map((w) => w.id));
    const joined = data.waiting.filter((w) => !had.has(w.id)).sort(byNumber);
    if (joined.length === 1) parts.push(`Queue number ${joined[0].queue_number} joined the queue.`);
    else if (joined.length > 1) parts.push(`${joined.length} patients joined the queue.`);
    if (parts.length && liveRef.current) {
      parts.push(`${data.waiting.length} waiting.`);
      liveRef.current.textContent = parts.join(" ");
    }
  }, [data]);
  return liveRef;
}
