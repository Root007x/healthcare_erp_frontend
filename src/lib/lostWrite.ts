"use client";

import { useCallback, useSyncExternalStore } from "react";
import { notifyManager, useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";
import { isApiError } from "@/api/client";

/**
 * After a write whose answer was lost, the screen says to check the list before trying
 * again (guide 9.3). That only helps if the list really was reloaded: the connection that
 * lost the answer is often still down. The writes invalidate what they may have changed,
 * so whatever on the page is still marked out of date hasn't been reloaded yet.
 */
export type ReloadState = "checking" | "failed" | "done";

const outOfDate = (q: Query) => {
  if (!q.state.isInvalidated || q.isDisabled()) return false;
  // Never loaded and refused by the server: that part of the page shows its own error.
  const e = q.state.error;
  return !(q.state.data === undefined && isApiError(e) && !e.networkError && e.status < 500);
};

function reloadState(qc: QueryClient): ReloadState {
  const left = qc.getQueryCache().findAll({ type: "active", predicate: outOfDate });
  if (left.length === 0) return "done";
  return left.some((q) => q.state.fetchStatus === "fetching") ? "checking" : "failed";
}

/** Whether what the page shows has been reloaded since the write, followed live. */
export function useReloadState() {
  const qc = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => qc.getQueryCache().subscribe(notifyManager.batchCalls(onChange)),
    [qc],
  );
  const state = useSyncExternalStore(
    subscribe,
    () => reloadState(qc),
    () => "checking" as const,
  );
  return { state, retry: () => void qc.refetchQueries({ type: "active", predicate: outOfDate }) };
}

/** Waits for the reload the write asked for. Invalidate first; true when it all arrived. */
export async function reloaded(qc: QueryClient): Promise<boolean> {
  await qc.refetchQueries({ type: "active", predicate: outOfDate }, { cancelRefetch: false });
  return reloadState(qc) === "done";
}

/** What to say in a form whose write got no answer. Invalidate first. */
export async function lostWriteError(qc: QueryClient, what = "The list"): Promise<Error> {
  return new Error(
    (await reloaded(qc))
      ? `The connection dropped before the hospital's system answered. ${what} has been reloaded: check it before trying again.`
      : `The connection dropped before the hospital's system answered, and ${what.toLowerCase()} couldn't be reloaded. It may have been saved: reload the page and check before trying again.`,
  );
}
