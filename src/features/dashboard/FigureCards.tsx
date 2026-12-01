"use client";

import NextLink from "next/link";
import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import MuiLink from "@mui/material/Link";
import EventBusyRounded from "@mui/icons-material/EventBusyRounded";
import HourglassTopRounded from "@mui/icons-material/HourglassTopRounded";
import Inventory2Rounded from "@mui/icons-material/Inventory2Rounded";
import MedicalServicesRounded from "@mui/icons-material/MedicalServicesRounded";
import PaymentsRounded from "@mui/icons-material/PaymentsRounded";
import PersonAddAlt1Rounded from "@mui/icons-material/PersonAddAlt1Rounded";
import type { Dashboard } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { MoneyText } from "@/components/ui";
import { config } from "@/config";

const intFmt = new Intl.NumberFormat(config.locale);

/** The day's headline numbers, one card each; the stock cards turn amber when non-zero. */
export function FigureCards({ data }: { data: Dashboard }) {
  const { can } = useAuth();
  const pharmacy = can("pharmacy:read");
  const withMoney = !!data.money;
  return (
    <Box
      component="ul"
      aria-label="Today's figures"
      sx={{
        m: 0,
        p: 0,
        listStyle: "none",
        display: "grid",
        gap: 2,
        gridTemplateColumns: {
          xs: "repeat(2, minmax(0, 1fr))",
          sm: "repeat(3, minmax(0, 1fr))",
          // Money reads longer than a count: its card gets more room.
          lg: withMoney ? "repeat(5, minmax(0, 1fr)) minmax(0, 1.5fr)" : "repeat(5, minmax(0, 1fr))",
        },
      }}
    >
      <Figure icon={<HourglassTopRounded />} label="Waiting now" value={intFmt.format(data.waiting)} />
      <Figure icon={<MedicalServicesRounded />} label="With a doctor now" value={intFmt.format(data.in_consultation)} />
      <Figure icon={<PersonAddAlt1Rounded />} label="New patients today" value={intFmt.format(data.new_patients)} />
      <Figure
        icon={<Inventory2Rounded />}
        label="Medicines low on stock"
        value={intFmt.format(data.low_stock_medicines)}
        href={pharmacy ? "/pharmacy?view=low" : undefined}
        warn={data.low_stock_medicines > 0}
      />
      <Figure
        icon={<EventBusyRounded />}
        label="Batches expiring soon"
        value={intFmt.format(data.expiring_batches)}
        href={pharmacy ? "/pharmacy?view=expiring" : undefined}
        warn={data.expiring_batches > 0}
      />
      {data.money && (
        <Figure
          icon={<PaymentsRounded />}
          label="Collected today"
          wide
          value={<MoneyText amount={data.money.collected} currency={config.currency} sx={{ font: "inherit" }} />}
        />
      )}
    </Box>
  );
}

function Figure({
  icon,
  label,
  value,
  href,
  warn,
  wide,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  href?: string;
  warn?: boolean;
  /** A money amount: full row on a phone, and the type shrinks to fit the card. */
  wide?: boolean;
}) {
  return (
    <Card
      component="li"
      sx={{
        p: 2.5,
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
        ...(wide && { gridColumn: { xs: "1 / -1", sm: "auto" }, order: { xs: -1, sm: 0 }, containerType: "inline-size" }),
        ...(warn && { bgcolor: "warning.container", borderColor: "transparent" }),
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: 40,
          height: 40,
          borderRadius: "10px",
          display: "grid",
          placeItems: "center",
          bgcolor: warn ? "background.paper" : "primary.container",
          color: warn ? "warning.main" : "primary.main",
          "& svg": { fontSize: 22 },
        }}
      >
        {icon}
      </Box>
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, minWidth: 0 }}>
        <Box
          component="span"
          sx={{
            fontSize: wide ? "min(1.9rem, 11.5cqi)" : { xs: "1.6rem", sm: "1.9rem" },
            lineHeight: 1.15,
            fontWeight: 500,
            fontVariantNumeric: "tabular-nums",
            color: "text.primary",
          }}
        >
          {value}
        </Box>
        <Box component="span" sx={{ typography: "body2", color: warn ? "text.primary" : "text.secondary" }}>
          {href ? (
            <MuiLink component={NextLink} href={href} color="inherit" underline="always" sx={{ textUnderlineOffset: "4px" }}>
              {label}
            </MuiLink>
          ) : (
            label
          )}
        </Box>
      </Box>
    </Card>
  );
}
