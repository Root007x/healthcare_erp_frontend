"use client";

import NextLink from "next/link";
import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import MuiLink from "@mui/material/Link";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import type { AppointmentStatus, Dashboard } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { Button, ButtonLink, ErrorNotice, LoadingBlock, MoneyText } from "@/components/ui";
import { config } from "@/config";
import { useHospitalToday, useMeasuredWidth } from "@/lib/hooks";
import { appointmentStatusLabel } from "@/lib/labels";
import { formatDay, formatTime } from "@/lib/time";
import { useDashboard } from "./api";

export function DashboardPage() {
  return (
    <Guard all={["reports:operational"]}>
      <DaySheet />
    </Guard>
  );
}

const intFmt = new Intl.NumberFormat(config.locale);

/**
 * Status tones from DESIGN.md. Text inside a block is white or near-black by the fill's
 * luminance; identity is never colour alone (the legend names every status with its count).
 */
const STATUS_ORDER: AppointmentStatus[] = [
  "scheduled",
  "checked_in",
  "in_consultation",
  "completed",
  "no_show",
  "cancelled",
];

const STATUS_FILL: Record<AppointmentStatus, { fill: string; text: string }> = {
  scheduled: { fill: "info.main", text: "info.contrastText" },
  checked_in: { fill: "warning.main", text: "warning.contrastText" },
  in_consultation: { fill: "marker.main", text: "text.primary" },
  completed: { fill: "primary.main", text: "primary.contrastText" },
  no_show: { fill: "error.main", text: "error.contrastText" },
  cancelled: { fill: "outline.strong", text: "text.primary" },
};

function DaySheet() {
  const { can } = useAuth();
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useDashboard();
  const today = useHospitalToday(data?.today);

  if (isPending) return <LoadingBlock label="Preparing today's sheet" />;
  if (!data) return <ErrorNotice error={error} onRetry={() => refetch()} />;

  const showAppointments = can("appointments:read");

  return (
    <Box sx={{ maxWidth: 768 }}>
      <Box component="header" sx={{ mb: 2.5, display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", columnGap: 3, rowGap: 1.5 }}>
        <Box sx={{ minWidth: 0 }}>
          <Box component="h1" sx={{ m: 0, typography: "h1" }}>
            <time dateTime={today}>{formatDay(today, "long")}</time>
          </Box>
          <Box component="p" sx={{ mt: 0.5, mb: 0, typography: "body2", color: "text.secondary" }}>
            Today at the hospital. Updates every minute
            {dataUpdatedAt ? (
              <>
                ; last at <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>{formatTime(new Date(dataUpdatedAt).toISOString())}</Box>
              </>
            ) : null}
            .
          </Box>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
          {showAppointments && (
            <>
              <ButtonLink href="/queue">Queue board</ButtonLink>
              <ButtonLink href={`/appointments?date=${today}`}>Today&apos;s appointments</ButtonLink>
            </>
          )}
          <Button variant="ghost" icon={<RefreshRounded fontSize="small" aria-hidden />} onClick={() => refetch()} loading={isFetching}>
            Refresh
          </Button>
        </Box>
      </Box>

      {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 2 }} />}

      <Box component="article" aria-label={`Day sheet for ${formatDay(today, "long")}`} sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <SheetPart title="Appointments">
          <AppointmentsBar counts={data.appointments_by_status} />
        </SheetPart>
        <Box component="section" aria-labelledby="right-now">
          <Box component="h2" id="right-now" sx={{ m: 0, mb: 1.5, typography: "h2" }}>
            Right now and so far today
          </Box>
          <Box component="dl" sx={{ m: 0, display: "grid", gap: 1.5, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" } }}>
            <Figure label="Waiting now" value={data.waiting} />
            <Figure label="With a doctor now" value={data.in_consultation} />
            <Figure label="New patients registered" value={data.new_patients} />
            <Figure
              label="Medicines low on stock"
              value={data.low_stock_medicines}
              href={can("pharmacy:read") ? "/pharmacy?view=low" : undefined}
              tone={data.low_stock_medicines > 0 ? "warning" : undefined}
            />
            <Figure
              label="Batches expiring soon"
              value={data.expiring_batches}
              href={can("pharmacy:read") ? "/pharmacy?view=expiring" : undefined}
              tone={data.expiring_batches > 0 ? "warning" : undefined}
            />
          </Box>
        </Box>
        {data.money && <MoneyPart money={data.money} />}
      </Box>
    </Box>
  );
}

function SheetPart({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <Card component="section" sx={{ px: { xs: 2, sm: 2.5 }, py: 2 }}>
      <Box sx={{ mb: 1.5, display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: 2, rowGap: 0.5 }}>
        <Box component="h2" sx={{ m: 0, typography: "h2" }}>
          {title}
        </Box>
        {note && (
          <Box component="p" sx={{ m: 0, typography: "body2", color: "text.muted" }}>
            {note}
          </Box>
        )}
      </Box>
      {children}
    </Card>
  );
}

/**
 * One figure as a small outlined card: the label, then the number. A figure that needs
 * attention (stock) gets the warning container; a link makes the whole label the way in.
 */
function Figure({ label, value, href, tone }: { label: string; value: number; href?: string; tone?: "warning" }) {
  return (
    <Card
      sx={{
        px: 2,
        py: 1.5,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 1,
        ...(tone === "warning" && { bgcolor: "warning.container", borderColor: "transparent" }),
      }}
    >
      <Box component="dt" sx={{ typography: "body2", color: "text.secondary" }}>
        {href ? (
          <MuiLink component={NextLink} href={href} color="inherit" underline="always" sx={{ textUnderlineOffset: "4px" }}>
            {label}
          </MuiLink>
        ) : (
          label
        )}
      </Box>
      <Box component="dd" sx={{ m: 0, fontSize: "1.75rem", lineHeight: 1.1, fontWeight: 500, fontVariantNumeric: "tabular-nums", color: "text.primary" }}>
        {intFmt.format(value)}
      </Box>
    </Card>
  );
}

/* ------------------------------------------------------ appointments bar */

function AppointmentsBar({ counts }: { counts: Dashboard["appointments_by_status"] }) {
  const [ref, width] = useMeasuredWidth<HTMLDivElement>();
  const parts = STATUS_ORDER.map((s) => ({ status: s, count: counts[s] ?? 0 }));
  const total = parts.reduce((n, p) => n + p.count, 0);
  const present = parts.filter((p) => p.count > 0);
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const summary = parts.map((p) => `${appointmentStatusLabel[p.status]} ${p.count}`).join(", ");

  return (
    <div ref={ref}>
      <Box component="p" sx={{ mt: 0, mb: 1.5, typography: "body2", color: "text.secondary" }}>
        <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 500, color: "text.primary" }}>
          {intFmt.format(total)}
        </Box>{" "}
        {total === 1 ? "appointment" : "appointments"} on today&apos;s list
      </Box>

      {total === 0 ? (
        <Box component="p" sx={{ m: 0, borderRadius: "8px", bgcolor: "background.default", px: 1.5, py: 1, typography: "body2", color: "text.secondary" }}>
          No appointments for today yet.
        </Box>
      ) : (
        <Box role="img" aria-label={`Appointments today by status: ${summary}.`} sx={{ display: "flex", height: 28, width: "100%", gap: "2px" }}>
          {present.map((p) => {
            // Usable width after the 2px gaps between blocks.
            const px = ((width - 2 * (present.length - 1)) * p.count) / total;
            const text = intFmt.format(p.count);
            const fits = px >= text.length * 8 + 14;
            const tone = STATUS_FILL[p.status];
            return (
              <Box
                key={p.status}
                sx={{ display: "flex", minWidth: 3, alignItems: "center", borderRadius: "4px", px: fits ? 0.75 : 0, bgcolor: tone.fill, color: tone.text }}
                style={{ flexGrow: p.count, flexBasis: 0 }}
                title={`${appointmentStatusLabel[p.status]}: ${text} (${share(p.count)}%)`}
              >
                {fits && (
                  <Box component="span" sx={{ typography: "body2", fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>
                    {text}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      )}

      <Box component="ul" aria-label="Legend" sx={{ m: 0, mt: 1.5, p: 0, listStyle: "none", display: "flex", flexWrap: "wrap", columnGap: 2.5, rowGap: 0.75, typography: "body2" }}>
        {parts.map((p) => (
          <Box component="li" key={p.status} sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, color: p.count === 0 ? "text.muted" : undefined }}>
            <Box component="span" aria-hidden sx={{ width: 10, height: 10, flexShrink: 0, borderRadius: "2px", bgcolor: STATUS_FILL[p.status].fill, opacity: p.count === 0 ? 0.5 : 1 }} />
            <span>{appointmentStatusLabel[p.status]}</span>
            <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", fontWeight: 500, color: "text.primary" }}>
              {intFmt.format(p.count)}
            </Box>
          </Box>
        ))}
      </Box>
    </div>
  );
}

/* ----------------------------------------------------------- ruled ledger */

function Ledger({ children }: { children: ReactNode }) {
  return (
    <Box component="dl" sx={{ m: 0, "& > div + div": { borderTop: 1, borderColor: "divider" } }}>
      {children}
    </Box>
  );
}

function LedgerRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5, py: 1.25, "&:first-of-type": { pt: 0 }, "&:last-of-type": { pb: 0 } }}>
      <Box component="dt" sx={{ flexShrink: 0, color: "text.secondary" }}>
        {label}
      </Box>
      <Box component="span" aria-hidden sx={{ minWidth: 24, flex: 1, transform: "translateY(-4px)", borderBottom: "1px dotted", borderColor: "outline.strong" }} />
      <Box component="dd" sx={{ m: 0, fontVariantNumeric: "tabular-nums", fontSize: "1.075rem", fontWeight: 500, color: "text.primary" }}>
        {value}
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ money */

function MoneyPart({ money }: { money: NonNullable<Dashboard["money"]> }) {
  // The dashboard's figures carry no currency: the hospital's one, from settings.
  const c = config.currency;
  return (
    <SheetPart title="Money today" note={`In ${c}`}>
      <Ledger>
        <LedgerRow label="Invoiced" value={<MoneyText amount={money.invoiced} currency={c} />} />
        <LedgerRow label="Collected" value={<MoneyText amount={money.collected} currency={c} />} />
        <LedgerRow label="Refunded" value={<MoneyText amount={money.refunded} currency={c} />} />
        <LedgerRow label="Net collected" value={<MoneyText amount={money.net_collected} currency={c} strong />} />
      </Ledger>
      <Box component="p" sx={{ mt: 1.5, mb: 0, typography: "caption", color: "text.muted" }}>
        Net collected is what was collected minus what was refunded.
      </Box>
    </SheetPart>
  );
}
