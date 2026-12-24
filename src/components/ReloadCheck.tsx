"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import { useReloadState } from "@/lib/lostWrite";
import Box from "@mui/material/Box";

/**
 * Inside a "we couldn't confirm it" notice: what to do once the page has been reloaded
 * (`children`), or that it hasn't been, with a way to try again.
 */
export function ReloadCheck({ children }: { children: ReactNode }) {
  const { state, retry } = useReloadState();
  if (state === "done") return <>{children}</>;
  if (state === "checking") return <>Reloading to check. Don&apos;t try again yet.</>;
  return (
    <>
      What&apos;s on record couldn&apos;t be reloaded, so the page may be out of date. It may have been saved: don&apos;t try again
      until you&apos;ve checked.
      <Box sx={{ mt: 1 }}>
        <Button size="sm" onClick={retry}>
          Reload
        </Button>
      </Box>
    </>
  );
}
