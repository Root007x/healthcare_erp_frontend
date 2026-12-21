"use client";

import { useState } from "react";
import { useHandlesCash, useMyCashShift } from "@/api/cashShifts";
import type { CashShift } from "@/api/types";
import { Button, DateTimeText, ErrorNotice, Ident, MoneyText, Notice, Skeleton, TextLink } from "@/components/ui";
import { CloseShiftDialog, OpenShiftDialog } from "./ShiftDialogs";
import Box from "@mui/material/Box";
import PointOfSaleRounded from "@mui/icons-material/PointOfSaleRounded";

/**
 * The billing desk's header line for the user's own drawer (guide 3.9): the open shift
 * with what it should hold, or an "Open shift" button.
 */
export function MyShiftBar() {
  const handlesCash = useHandlesCash();
  const { data: shift, error, refetch, isPending } = useMyCashShift();
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState<CashShift | null>(null);
  if (!handlesCash) return null;

  return (
    <Box
      sx={{
        mb: 3,
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 2,
        border: 1,
        borderColor: "divider",
        borderRadius: "8px",
        bgcolor: "background.paper",
        px: 2,
        py: 1.5,
      }}
    >
      <PointOfSaleRounded sx={{ fontSize: 20, color: "text.muted" }} aria-hidden />
      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ flex: 1 }} />
      ) : isPending ? (
        <Skeleton sx={{ height: 20, width: 280 }} />
      ) : shift ? (
        <>
          <Box sx={{ minWidth: 0, flex: 1, typography: "body2" }}>
            <Box component="span" sx={{ fontWeight: 500 }}>
              Cash shift <Ident>{shift.number}</Ident> open
            </Box>{" "}
            <Box component="span" sx={{ color: "text.secondary" }}>
              since <DateTimeText iso={shift.opened_at} mode="time" /> · drawer should hold{" "}
              <MoneyText amount={shift.expected} strong sx={{ color: "text.primary" }} />
            </Box>
          </Box>
          <TextLink href={`/billing/shifts/${shift.id}`} sx={{ typography: "body2" }}>
            Cash lines
          </TextLink>
          <Button size="sm" onClick={() => setClosing(shift)}>
            Close shift
          </Button>
        </>
      ) : (
        <>
          <Box sx={{ minWidth: 0, flex: 1, typography: "body2" }}>
            <Box component="span" sx={{ fontWeight: 500 }}>
              No cash shift open
            </Box>{" "}
            <Box component="span" sx={{ color: "text.secondary" }}>
              Open one before taking or giving back cash. Card and mobile payments don&apos;t need one.
            </Box>
          </Box>
          <Button size="sm" variant="primary" onClick={() => setOpening(true)}>
            Open shift
          </Button>
        </>
      )}
      <OpenShiftDialog open={opening} onClose={() => setOpening(false)} />
      <CloseShiftDialog shift={closing} onClose={() => setClosing(null)} />
    </Box>
  );
}

/**
 * Inside a payment or refund dialog, while the method is cash: which drawer it goes into,
 * or, without an open shift, a way to open one first (guide 3.9). The server still
 * decides; its 400 is shown as it comes.
 */
export function CashShiftNotice({ direction }: { direction: "in" | "out" }) {
  const { data: shift, error, refetch, isPending } = useMyCashShift();
  const [opening, setOpening] = useState(false);
  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} compact />;
  if (isPending) return <Skeleton sx={{ height: 40 }} />;
  return (
    <>
      {shift ? (
        <Box component="p" sx={{ m: 0, typography: "body2", color: "text.secondary" }}>
          {direction === "in" ? "Goes into" : "Comes out of"} your cash shift <Ident>{shift.number}</Ident>; the drawer
          should hold <MoneyText amount={shift.expected} /> now.
        </Box>
      ) : (
        <Notice
          tone="caution"
          title="You have no cash shift open"
          action={
            <Button size="sm" onClick={() => setOpening(true)}>
              Open shift
            </Button>
          }
        >
          Cash {direction === "in" ? "goes into" : "comes out of"} your own drawer. Open a shift first, or choose another
          method.
        </Notice>
      )}
      <OpenShiftDialog open={opening} onClose={() => setOpening(false)} />
    </>
  );
}
