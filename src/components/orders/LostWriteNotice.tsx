"use client";

import { ReloadCheck } from "@/components/ReloadCheck";
import { Button, Notice } from "@/components/ui";

/** "May have been saved" after a lost connection: reload, then let the person check. */
export function LostWriteNotice({ what, onDismiss }: { what: string; onDismiss: () => void }) {
  return (
    <Notice
      tone="caution"
      title={`We couldn't confirm ${what}`}
      action={
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      }
    >
      The connection dropped before the hospital&apos;s system answered.{" "}
      <ReloadCheck>The list has been reloaded: check it before trying again, so nothing is done twice.</ReloadCheck>
    </Notice>
  );
}
