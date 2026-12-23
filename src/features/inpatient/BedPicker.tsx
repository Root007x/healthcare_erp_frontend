"use client";

import { useBedBoard } from "@/api/admissions";
import { EmptyState, ErrorNotice, LoadingBlock, MoneyText } from "@/components/ui";
import Box from "@mui/material/Box";

/**
 * The free beds from the bed board, ward by ward, as radio buttons (guide 3.15). The
 * board polls, so a bed another desk just took disappears; the server's "This bed is
 * taken" still decides.
 */
export function BedPicker({
  name,
  value,
  onChange,
  error,
  saving,
}: {
  name: string;
  value: string;
  onChange: (bedId: string) => void;
  error?: string;
  /** The choice is being saved: once it is, the board shows it taken, by this patient. */
  saving?: boolean;
}) {
  const board = useBedBoard();
  if (board.error && !board.data) return <ErrorNotice compact error={board.error} onRetry={() => board.refetch()} />;
  if (!board.data) return <LoadingBlock label="Loading free beds" />;
  const wards = board.data.wards.map((w) => ({ ...w, beds: w.beds.filter((b) => !b.occupant) })).filter((w) => w.beds.length > 0);
  if (wards.length === 0) return <EmptyState title="No free beds">Every bed in use has a patient in it.</EmptyState>;
  // The chosen bed went to someone else while this was open.
  const gone = !saving && !!value && !wards.some((w) => w.beds.some((b) => b.id === value));

  return (
    <Box role="radiogroup" aria-label="Free beds" aria-describedby={error || gone ? `${name}-error` : undefined}>
      {(error || gone) && (
        <Box id={`${name}-error`} role={gone ? "alert" : undefined} sx={{ mb: 1, typography: "body2", color: "error.main" }}>
          {gone ? "That bed was just taken. Choose another." : error}
        </Box>
      )}
      {wards.map((w) => (
        <Box component="fieldset" key={w.id} sx={{ m: 0, p: 0, border: 0, minWidth: 0, "& + &": { mt: 2 } }}>
          <Box component="legend" sx={{ p: 0, mb: 0.75, typography: "subtitle2" }}>
            {w.name}
          </Box>
          <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))" }}>
            {w.beds.map((b) => (
              <Box
                component="label"
                key={b.id}
                sx={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 1,
                  p: 1.25,
                  minHeight: 44,
                  borderRadius: 1,
                  border: 1,
                  borderColor: value === b.id ? "primary.main" : "divider",
                  bgcolor: value === b.id ? "background.default" : undefined,
                  cursor: "pointer",
                }}
              >
                <Box
                  component="input"
                  type="radio"
                  name={name}
                  value={b.id}
                  checked={value === b.id}
                  onChange={() => onChange(b.id)}
                  sx={{ mt: 0.5, width: "16px", height: "16px", flexShrink: 0, accentColor: "var(--mui-palette-primary-main)" }}
                />
                <span>
                  <Box component="span" sx={{ display: "block", fontWeight: 500 }}>
                    {b.label}
                  </Box>
                  <Box component="span" sx={{ typography: "caption", color: "text.secondary" }}>
                    <MoneyText amount={b.daily_charge.price} /> a day
                  </Box>
                </span>
              </Box>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
