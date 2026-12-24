"use client";

import Link from "next/link";
import { useState } from "react";
import type { ReferralListed, ReferralState } from "@/api/types";
import { useDepartments, useDoctors } from "@/api/lookups";
import { useReferrals } from "@/api/referrals";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  Checkbox,
  DateInput,
  DateTimeText,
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
import { options, referralStateLabel } from "@/lib/labels";
import { addDays, formatDay, formatTime, hospitalDayOf, isValidDay } from "@/lib/time";
import { ReferralDialog, ReferralStateMark, ReferredTo, UrgencyMark, rangeProblem } from "./shared";
import Box from "@mui/material/Box";

const LIMIT = 50;

export function ReferralsPage() {
  return (
    <Guard all={["appointments:read"]}>
      <Referrals />
    </Guard>
  );
}

/** The link that books a referral: patient, the named doctor (if any) and the referral. */
export function bookReferralHref(r: Pick<ReferralListed, "id" | "patient" | "to_doctor" | "referred_at">) {
  const p = new URLSearchParams({ patient: r.patient.id, referral: r.id, on: hospitalDayOf(r.referred_at) });
  if (r.to_doctor) p.set("doctor", r.to_doctor.id);
  return `/appointments/new?${p}`;
}

function Referrals() {
  const { can, doctorId: myDoctorId } = useAuth();
  const today = useHospitalToday();
  const [rawFrom, setFrom] = useSearchParamState("from", addDays(today, -30));
  const [rawTo, setTo] = useSearchParamState("to", today);
  const from = isValidDay(rawFrom) ? rawFrom : addDays(today, -30);
  const to = isValidDay(rawTo) ? rawTo : today;
  const [departmentId, setDepartmentId] = useSearchParamState("department");
  const [toDoctor, setToDoctor] = useSearchParamState("doctor");
  const [state, setState] = useSearchParamState("state");
  const [offset, setOffset] = useOffset();
  const [reading, setReading] = useState<string | null>(null);
  const departments = useDepartments();
  const doctors = useDoctors();

  const toMe = !!myDoctorId && toDoctor === myDoctorId;
  const problem = rangeProblem(from, to);
  const { data, error, isPending, isFetching, refetch } = useReferrals(
    {
      date_from: from,
      date_to: to,
      to_department_id: departmentId || undefined,
      to_doctor_id: toDoctor || undefined,
      state: (state || undefined) as ReferralState | undefined,
      offset,
      limit: LIMIT,
    },
    !problem,
  );
  const canBook = can("appointments:manage");
  const canRead = can("consultations:read");
  const filtered = !!(state || departmentId || toDoctor);

  return (
    <>
      <PageHeader
        title="Referrals"
        description="Patients one doctor referred to a colleague or a department. Urgent first, then oldest first. Book the visit from here so the referral knows."
      />

      <Toolbar>
        <Field label="Referred from" htmlFor="ref-from" error={problem ?? undefined}>
          <DateInput id="ref-from" value={from} onChange={(e) => e.target.value && setFrom(e.target.value, { offset: null })} />
        </Field>
        <Field label="To" htmlFor="ref-to">
          <DateInput id="ref-to" value={to} onChange={(e) => e.target.value && setTo(e.target.value, { offset: null })} />
        </Field>
        {can("departments:read") && (
          <Field label="Department" htmlFor="ref-dept" sx={{ width: { xs: "100%", sm: "200px" } }}>
            <Select id="ref-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value, { offset: null })}>
              <option value="">All departments</option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {can("staff:read") && (
          <Field label="Referred to" htmlFor="ref-doctor" sx={{ width: { xs: "100%", sm: "220px" } }}>
            <Select id="ref-doctor" value={toDoctor} onChange={(e) => setToDoctor(e.target.value, { offset: null })}>
              <option value="">Any doctor</option>
              {doctors.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="State" htmlFor="ref-state" sx={{ width: { xs: "100%", sm: "170px" } }}>
          <Select id="ref-state" value={state} onChange={(e) => setState(e.target.value, { offset: null })}>
            <option value="">Any state</option>
            {options(referralStateLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        {myDoctorId && (
          <Checkbox
            label="Referred to me"
            hint="Named for you, or booked with you"
            checked={toMe}
            onChange={(e) => setToDoctor(e.target.checked ? myDoctorId : "", { offset: null })}
          />
        )}
      </Toolbar>

      {problem ? null : error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading referrals" />
      ) : data.items.length === 0 ? (
        <EmptyState title={filtered ? "No referrals match these filters" : "No referrals in these dates"}>
          {toMe
            ? "Department referrals not yet booked show under the department, not under a doctor."
            : "Doctors refer patients from the consultation. Those made in this range show here."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {error && <ErrorNotice error={error} onRetry={() => refetch()} compact sx={{ mb: 1.5 }} />}
          <Table label="Referrals">
            <THead>
              <tr>
                <TH>Referred</TH>
                <TH>Patient</TH>
                <TH>From</TH>
                <TH>To</TH>
                <TH>State</TH>
                <TH>Visit</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((r) => (
                <TR key={r.id} muted={r.state === "cancelled" || r.state === "seen"}>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0.5 }}>
                      <DateTimeText iso={r.referred_at} />
                      <UrgencyMark urgency={r.urgency} />
                    </Box>
                  </TD>
                  <TD>
                    <Box component="span" sx={{ display: "flex", flexDirection: "column" }}>
                      <Box
                        component={Link}
                        href={`/patients/${r.patient.id}`}
                        sx={{ fontWeight: 500, "&:hover": { textDecoration: "underline" } }}
                      >
                        {r.patient.full_name}
                      </Box>
                      <Box component="span" sx={{ typography: "mono", color: "text.muted" }}>
                        {r.patient.patient_number}
                        {r.patient.phone ? ` · ${r.patient.phone}` : ""}
                      </Box>
                    </Box>
                  </TD>
                  <TD>{r.from_doctor.full_name}</TD>
                  <TD>
                    <ReferredTo doctor={r.to_doctor} department={r.to_department} />
                  </TD>
                  <TD>
                    <ReferralStateMark state={r.state} />
                  </TD>
                  <TD>
                    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                      {r.appointment ? (
                        <Box
                          component={Link}
                          href={`/appointments/${r.appointment.id}`}
                          sx={{ color: "primary.main", fontVariantNumeric: "tabular-nums", "&:hover": { textDecoration: "underline" } }}
                        >
                          {formatDay(r.appointment.queue_date)}
                          {r.appointment.start_at ? `, ${formatTime(r.appointment.start_at)}` : ", walk-in"} with{" "}
                          {r.appointment.doctor.full_name}
                        </Box>
                      ) : (
                        r.state === "pending" &&
                        canBook && (
                          <ButtonLink href={bookReferralHref(r)} size="sm" aria-label={`Book the referral for ${r.patient.full_name}`}>
                            Book
                          </ButtonLink>
                        )
                      )}
                      {canRead && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setReading(r.id)}
                          aria-label={`Read the referral for ${r.patient.full_name}`}
                        >
                          Read referral
                        </Button>
                      )}
                    </Box>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="referrals" />
        </Box>
      )}

      <ReferralDialog id={reading} onClose={() => setReading(null)} />
    </>
  );
}
