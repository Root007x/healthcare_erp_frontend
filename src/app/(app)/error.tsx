"use client";

import { useEffect } from "react";
import Box from "@mui/material/Box";
import { Button, EmptyState, Ident } from "@/components/ui";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <EmptyState
      titleAs="h1"
      title="This screen hit an unexpected problem"
      action={
        <Button variant="primary" onClick={reset}>
          Try again
        </Button>
      }
      sx={{ py: 8 }}
    >
      Nothing you saved earlier is affected. Try again; if it keeps happening, tell support what you were doing.
      {error.digest && (
        <Box component="span" sx={{ display: "block", mt: 1, typography: "caption", color: "text.muted" }}>
          Reference <Ident>{error.digest}</Ident>
        </Box>
      )}
    </EmptyState>
  );
}
