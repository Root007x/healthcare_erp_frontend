"use client";

import { useQuery } from "@tanstack/react-query";
import { Button, ErrorNotice, LoadingBlock, Notice, TextLink } from "@/components/ui";
import Box from "@mui/material/Box";

/**
 * After a new record's answer was lost (guide 9.3): saving again could add the same person
 * twice. Searches for the name just sent, and unlocks the form only once the person has
 * looked at what is on record.
 */
export function LostCreateNotice({
  title,
  name,
  search,
  onNotThere,
}: {
  title: string;
  /** The name that was sent. */
  name: string;
  search: (name: string, signal: AbortSignal) => Promise<{ id: string; href: string; label: string }[]>;
  /** The person says it isn't in the list: saving is allowed again. */
  onNotThere: () => void;
}) {
  const found = useQuery({
    queryKey: ["lost-create", title, name],
    queryFn: ({ signal }) => search(name, signal),
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <Notice
      tone="caution"
      live="assertive"
      title={title}
      action={
        <Button size="sm" variant="ghost" onClick={() => void found.refetch()} loading={found.isFetching}>
          Search again
        </Button>
      }
    >
      The connection dropped before the hospital&apos;s system answered. Check that {name} isn&apos;t already there before you save
      again, or they could be added twice.
      <Box sx={{ mt: 1 }}>
        {found.isError ? (
          <ErrorNotice error={found.error} compact />
        ) : !found.data ? (
          <LoadingBlock label={`Searching for ${name}`} sx={{ py: 1 }} />
        ) : (
          <>
            {found.data.length === 0 ? (
              <Box component="p" sx={{ m: 0 }}>
                Nobody by this name is on record.
              </Box>
            ) : (
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {found.data.map((r) => (
                  <li key={r.id}>
                    <TextLink href={r.href}>{r.label}</TextLink>
                  </li>
                ))}
              </Box>
            )}
            <Button size="sm" sx={{ mt: 1 }} disabled={found.isFetching} onClick={onNotThere}>
              {found.data.length === 0 ? "Let me save again" : "None of these, let me save again"}
            </Button>
          </>
        )}
      </Box>
    </Notice>
  );
}
