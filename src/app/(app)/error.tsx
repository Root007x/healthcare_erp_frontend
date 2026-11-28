"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="py-16 text-center">
      <h1 className="text-xl font-semibold">This screen hit an unexpected problem</h1>
      <p className="mx-auto mt-1 max-w-md text-ink-2">
        Nothing you saved earlier is affected. Try again; if it keeps happening, tell support what you were doing.
      </p>
      {error.digest && <p className="ident mt-2 text-xs text-ink-3">Reference {error.digest}</p>}
      <Button variant="primary" className="mt-5" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
