"use client";

import Link from "next/link";
import type { FollowUp, FollowUpState } from "@/api/types";
import { useDoctors } from "@/api/lookups";
import { useFollowUps } from "@/api/referrals";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  DateInput,
  DayText,
  EmptyState,
  ErrorNotice,
  Field,
  LoadingBlock,
  PageHeader,
  Pagination,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
} from "@/components/ui";
import { useHospitalToday, useOffset, useSearchParamState } from "@/lib/hooks";
import { followUpStateLabel, options } from "@/lib/labels";
import { addDays, formatDay, formatTime, isValidDay } from "@/lib/time";
import { FollowUpStateMark, rangeProblem } from "./shared";
import Box from "@mui/material/Box";

const LIMIT = 50;

export function FollowUpsPage() {
  return (
    <Guard all={["appointments:read"]}>
      <FollowUps />
    </Guard>
  );
}

/** The link that books a follow-up: patient, doctor, day and the consultation pre-filled. `on` finds it in the list. */
export function bookFollowUpHref(f: FollowUp, today: string) {
  const p = new URLSearchParams({ patient: f.patient.id, doctor: f.doctor.id, follow_up: f.consultation_id, on: f.follow_up_date });
  if (f.follow_up_date > today) p.set("day", f.follow_up_date);
  return `/appointments/new?${p}`;
}

function FollowUps() {
  const { can } = useAuth();
  const today = useHospitalToday();
  // A fortnight back by default, so missed ones show without changing the dates.
  const [rawFrom, setFrom] = useSearchParamState("from", addDays(today, -14));
  const [rawTo, setTo] = useSearchParamState("to", addDays(today, 30));
  const from = isValidDay(rawFrom) ? rawFrom : addDays(today, -14);
  const to = isValidDay(rawTo) ? rawTo : addDays(today, 30);
  const [doctorId, setDoctorId] = useSearchParamState("doctor");
  const [state, setState] = useSearchParamState("state");
  const [offset, setOffset] = useOffset();
  const doctors = useDoctors();

  const problem = rangeProblem(from, to);
  const { data, error, isPending, isFetching, refetch } = useFollowUps(
    {
      date_from: from,
      date_to: to,
      doctor_id: doctorId || undefined,
      state: (state || undefined) as FollowUpState | undefined,
      offset,
      limit: LIMIT,
    },
    !problem,
  );
  const canBook = can("appointments:manage");
  const filtered = !!(state || doctorId);

  return (
    <>
      <PageHeader
        title="Follow-ups"
        description="Patients the doctors asked to come back, by the date they asked for. Book the visit from here so it counts as the follow-up."
      />

      <Toolbar>
        <Field label="From" htmlFor="fu-from" error={problem ?? undefined}>
          <DateInput id="fu-from" value={from} onChange={(e) => e.target.value && setFrom(e.target.value, { offset: null })} />
        </Field>
        <Field label="To" htmlFor="fu-to">
          <DateInput id="fu-to" value={to} onChange={(e) => e.target.value && setTo(e.target.value, { offset: null })} />
        </Field>
        {can("staff:read") && (
          <Field label="Asked by" htmlFor="fu-doctor" sx={{ width: { xs: "100%", sm: "240px" } }}>
            <Select id="fu-doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value, { offset: null })}>
              <option value="">All doctors</option>
              {doctors.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="State" htmlFor="fu-state" sx={{ width: { xs: "100%", sm: "180px" } }}>
          <Select id="fu-state" value={state} onChange={(e) => setState(e.target.value, { offset: null })}>
            <option value="">Any state</option>
            {options(followUpStateLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
      </Toolbar>

      {problem ? null : error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading follow-ups" />
      ) : data.items.length === 0 ? (
        <EmptyState title={filtered ? "No follow-ups match these filters" : "No follow-ups in these dates"}>
          Doctors set a follow-up date in the consultation. Those dated in this range show here.
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 1.5 }} />}
          <Table label="Follow-ups">
            <THead>
              <tr>
                <TH>Due</TH>
                <TH>Patient</TH>
                <TH>Asked by</TH>
                <TH>State</TH>
                <TH>Visit</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((f) => (
                <TR key={f.consultation_id} muted={f.state === "attended"}>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <DayText day={f.follow_up_date} />
                    {f.follow_up_date === today && (
                      <Box component="span" sx={{ display: "block", fontSize: "0.78rem", color: "text.muted" }}>
                        Today
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
                      <Box
                        component={Link}
                        href={`/patients/${f.patient.id}`}
                        sx={{ fontWeight: 500, "&:hover": { textDecoration: "underline" } }}
                      >
                        {f.patient.full_name}
                      </Box>
                      <Box component="span" sx={{ typography: "mono", color: "text.muted" }}>
                        {f.patient.patient_number}
                        {f.patient.phone ? ` · ${f.patient.phone}` : ""}
                      </Box>
                    </Box>
                  </TD>
                  <TD>
                    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
                      <span>{f.doctor.full_name}</span>
                      <Box component="span" sx={{ fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
                        Seen {formatDay(f.visit_date)}
                      </Box>
                    </Box>
                  </TD>
                  <TD>
                    <FollowUpStateMark state={f.state} />
                  </TD>
                  <TD>
                    <VisitCell f={f} today={today} canBook={canBook} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="follow-ups" />
        </Box>
      )}
    </>
  );
}

function VisitCell({ f, today, canBook }: { f: FollowUp; today: string; canBook: boolean }) {
  if (f.appointment) {
    const a = f.appointment;
    return (
      <Box
        component={Link}
        href={`/appointments/${a.id}`}
        sx={{ color: "primary.main", fontVariantNumeric: "tabular-nums", "&:hover": { textDecoration: "underline" } }}
      >
        {formatDay(a.queue_date)}
        {a.start_at ? `, ${formatTime(a.start_at)}` : ", walk-in"} with {a.doctor.full_name}
      </Box>
    );
  }
  if (!canBook) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      {f.state === "missed" && (
        <Box component="span" sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>
          Call the patient, then
        </Box>
      )}
      <ButtonLink href={bookFollowUpHref(f, today)} size="sm" aria-label={`Book the follow-up for ${f.patient.full_name}`}>
        Book
      </ButtonLink>
    </Box>
  );
}
