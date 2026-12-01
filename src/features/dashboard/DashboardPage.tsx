"use client";

import Box from "@mui/material/Box";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { reportKeys } from "@/api/reports";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { Button, ButtonLink, ErrorNotice, LoadingBlock } from "@/components/ui";
import { useHospitalToday } from "@/lib/hooks";
import { formatDay, formatTime } from "@/lib/time";
import { useDashboard } from "./api";
import { AppointmentsDonut } from "./AppointmentsDonut";
import { DoctorLoadChart } from "./DoctorLoadChart";
import { FigureCards } from "./FigureCards";
import { MoneyToday } from "./MoneyToday";
import { PatientsTrend } from "./PatientsTrend";
import { RevenueTrend } from "./RevenueTrend";

export function DashboardPage() {
  return (
    <Guard all={["reports:operational"]}>
      <DaySheet />
    </Guard>
  );
}

/** Two columns from md up, `left` of 12; one column below. */
const row = (left: number) => ({
  display: "grid",
  gap: 2.5,
  alignItems: "stretch",
  gridTemplateColumns: { xs: "minmax(0, 1fr)", md: `minmax(0, ${left}fr) minmax(0, ${12 - left}fr)` },
});

/**
 * Today at the hospital. `/dashboard` is polled every minute and drives the figures, the
 * donut and today's money; the doctor load and the 7-day trends come from the reports,
 * which refresh only with the Refresh button (guide 9.1).
 */
function DaySheet() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt } = useDashboard();
  const reportsFetching = useIsFetching({ queryKey: reportKeys.all }) > 0;
  const today = useHospitalToday(data?.today);

  if (isPending) return <LoadingBlock label="Preparing today's sheet" />;
  if (!data) return <ErrorNotice error={error} onRetry={() => refetch()} />;

  const refresh = () => {
    void refetch();
    void qc.invalidateQueries({ queryKey: reportKeys.all });
  };

  return (
    <Box sx={{ maxWidth: 1600 }}>
      <Box
        component="header"
        sx={{ mb: 3, display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", columnGap: 3, rowGap: 1.5 }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Box component="h1" sx={{ m: 0, typography: "h1" }}>
            <time dateTime={today}>{formatDay(today, "long")}</time>
          </Box>
          <Box component="p" sx={{ mt: 0.5, mb: 0, typography: "body2", color: "text.secondary" }}>
            Today at the hospital. Figures update every minute
            {dataUpdatedAt ? (
              <>
                ; last at{" "}
                <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatTime(new Date(dataUpdatedAt).toISOString())}
                </Box>
              </>
            ) : null}
            .
          </Box>
        </Box>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
          {can("appointments:read") && (
            <>
              <ButtonLink href="/queue">Queue board</ButtonLink>
              <ButtonLink href={`/appointments?date=${today}`}>Today&apos;s appointments</ButtonLink>
            </>
          )}
          <Button
            variant="ghost"
            icon={<RefreshRounded fontSize="small" aria-hidden />}
            onClick={refresh}
            loading={isFetching || reportsFetching}
          >
            Refresh
          </Button>
        </Box>
      </Box>

      {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 2 }} />}

      <Box component="article" aria-label={`Day sheet for ${formatDay(today, "long")}`} sx={{ display: "grid", gap: 2.5 }}>
        <FigureCards data={data} />
        <Box sx={row(5)}>
          <AppointmentsDonut counts={data.appointments_by_status} />
          <DoctorLoadChart today={today} />
        </Box>
        {data.money && (
          <Box sx={row(7)}>
            <RevenueTrend today={today} />
            <MoneyToday money={data.money} />
          </Box>
        )}
        <PatientsTrend today={today} />
      </Box>
    </Box>
  );
}
