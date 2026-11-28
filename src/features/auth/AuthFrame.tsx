"use client";

import type { ReactNode } from "react";
import { config } from "@/config";
import { useMounted, useNow } from "@/lib/hooks";
import { hospitalClock, zoneShortName } from "@/lib/time";

export function AuthFrame({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr_auto] px-4 sm:px-8">
      <header className="flex items-center justify-between py-5">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
            <rect width="32" height="32" rx="7" fill="var(--color-scrub)" />
            <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="var(--color-paper)" />
          </svg>
          <span className="font-semibold text-ink">{config.hospitalName}</span>
        </div>
        <Clock />
      </header>
      <main className="flex items-start justify-center pt-[8vh]">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">{title}</h1>
          {intro && <div className="mt-1.5 text-ink-2">{intro}</div>}
          <div className="mt-6">{children}</div>
        </div>
      </main>
      <footer className="py-5 text-xs text-ink-3">For hospital staff. Every access to patient records is logged.</footer>
    </div>
  );
}

function Clock() {
  const mounted = useMounted();
  const now = useNow(15_000);
  if (!mounted) return null;
  const { day, time } = hospitalClock(now);
  return (
    <p className="text-right text-sm tabular text-ink-2">
      {day}, {time} <span className="text-ink-3">{zoneShortName()}</span>
    </p>
  );
}
