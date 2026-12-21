import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { Button } from "@/components/ui";

/* ------------------------------------------------------------- hand-over */

/**
 * Turning two-factor login on ends every session, this one included (guide 3.1), so the
 * new recovery codes are shown on the login page: shown on My account, they would be lost
 * the moment a request hit the dead session. They cross that one navigation in memory
 * only, never in storage or the address, and a reload drops them.
 */
let handedOver: string[] | null = null;

export const handOverRecoveryCodes = (codes: string[]) => {
  handedOver = codes;
};
export const handedOverRecoveryCodes = () => handedOver;
export const dropRecoveryCodes = () => {
  handedOver = null;
};

/* ------------------------------------------------------------------ view */

const mono = { fontFamily: "'Roboto Mono', ui-monospace, SFMono-Regular, monospace" } as const;

/** Shown once, never kept: the person downloads them or writes them down. */
export function RecoveryCodesView({
  codes,
  onDone,
  doneLabel,
}: {
  codes: string[];
  onDone: () => void;
  doneLabel: string;
}) {
  const download = () => {
    const text = `Recovery codes for two-factor login. Each works once.\n\n${codes.join("\n")}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "recovery-codes.txt" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Stack spacing={2}>
      <Box component="p" sx={{ m: 0, typography: "body2" }}>
        If you lose your phone, each of these signs you in once instead of a code. They won&apos;t be shown again.
      </Box>
      <Box
        component="ul"
        aria-label="Recovery codes"
        sx={{
          ...mono,
          m: 0,
          listStyle: "none",
          display: "grid",
          gridTemplateColumns: "repeat(2, max-content)",
          columnGap: 4,
          rowGap: 0.5,
          p: 2,
          bgcolor: "background.default",
          border: 1,
          borderColor: "divider",
          borderRadius: "8px",
        }}
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        <Button onClick={download}>Download</Button>
        <Button variant="primary" onClick={onDone}>
          {doneLabel}
        </Button>
      </Box>
    </Stack>
  );
}
