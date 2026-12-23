"use client";

import type { ReactNode } from "react";
import { usePatientOverview } from "@/api/patientChart";
import type { HistoryEntry, PatientOverview, Prescription } from "@/api/types";
import {
  DateTimeText,
  DayText,
  ErrorNotice,
  LoadingBlock,
  MoneyText,
  Notice,
  Section,
  StatusMark,
  TextLink,
} from "@/components/ui";
import { consentKindLabel, consentStatusLabel, doseStatusLabel, routeLabel, severityLabel } from "@/lib/labels";
import { addDays, hospitalDayOf } from "@/lib/time";
import { readingParts } from "@/lib/vitals";
import Box from "@mui/material/Box";

/**
 * The chart's first screen (guide 3.2): the patient at a glance from one audited call.
 * A section the reader may not see is left out of `included`, so its panel is hidden;
 * an included empty list says "None recorded".
 */
export function PatientOverviewTab({ patientId }: { patientId: string }) {
  const { data, error, refetch } = usePatientOverview(patientId);
  if (error && !data) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!data) return <LoadingBlock label="Loading the overview" />;
  const has = (s: PatientOverview["included"][number]) => data.included.includes(s);

  const due = data.vaccinations_due ?? [];
  const panels: ReactNode[] = [];

  if (has("medical_history")) {
    panels.push(
      <Section
        key="history"
        title="Medical history"
        actions={<TabLink tab="history">Full history</TabLink>}
      >
        <HistoryGroup title="Allergies" entries={data.allergies ?? []} alert />
        <HistoryGroup title="Long-term conditions" entries={data.chronic_conditions ?? []} />
        <HistoryGroup title="Medicines they take (reported)" entries={data.current_medications ?? []} />
      </Section>,
    );
  }

  if (has("vital_signs")) {
    const v = data.latest_vital_signs;
    panels.push(
      <Section key="vitals" title="Latest vital signs" actions={<TabLink tab="vitals">All readings</TabLink>}>
        {v ? (
          <>
            <Box sx={{ typography: "body2", color: "text.secondary", mb: 1.5 }}>
              Taken <DateTimeText iso={v.measured_at} />
            </Box>
            <Box component="dl" sx={{ m: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 1.5 }}>
              {readingParts(v).map((p) => (
                <Box key={p.label}>
                  <Box component="dt" sx={{ typography: "caption", color: "text.muted" }}>
                    {p.label}
                  </Box>
                  <Box component="dd" sx={{ m: 0, fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>
                    {p.value}
                  </Box>
                </Box>
              ))}
            </Box>
          </>
        ) : (
          <None>None recorded</None>
        )}
      </Section>,
    );
  }

  if (has("prescriptions")) {
    panels.push(
      <Section
        key="rx"
        title="Prescribed medicines still being taken"
        actions={<TabLink tab="prescriptions">All prescriptions</TabLink>}
      >
        {data.running_prescriptions?.length ? (
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 1.5, pt: 1.5, borderTop: 1, borderColor: "divider" } }}>
            {data.running_prescriptions.map((rx) => (
              <RunningPrescription key={rx.id} rx={rx} />
            ))}
          </Box>
        ) : (
          <None>None running</None>
        )}
      </Section>,
    );
  }

  if (has("inpatient_care")) {
    panels.push(
      <Section
        key="ward"
        title="Medicines on the current stay"
        actions={
          data.ward_medicines?.length ? (
            <TextLink href={`/admissions/${data.ward_medicines[0].admission_id}?tab=medicines`}>Medicine chart</TextLink>
          ) : undefined
        }
      >
        {data.ward_medicines?.length ? (
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {data.ward_medicines.map((m) => (
              <li key={m.id}>
                <Box component="span" sx={{ fontWeight: 500 }}>
                  {m.medicine.name}
                </Box>{" "}
                {m.dose}, {routeLabel[m.route].toLowerCase()}, {m.frequency}
                {m.as_needed ? " (as needed)" : ""}
              </li>
            ))}
          </Box>
        ) : (
          <None>None: not admitted, or nothing ordered on the ward</None>
        )}
      </Section>,
    );
  }

  if (has("lab_results")) {
    panels.push(
      <Section key="lab" title="Recent lab results">
        {data.recent_lab_results?.length ? (
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 1.25 } }}>
            {data.recent_lab_results.map((r) => (
              <li key={r.id}>
                <Box sx={{ display: "flex", gap: 1, alignItems: "baseline", flexWrap: "wrap" }}>
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    {r.lab_test.name}
                  </Box>
                  <Box component="span" sx={{ typography: "caption", color: "text.muted" }}>
                    {r.order.number} · <DateTimeText iso={r.result?.recorded_at ?? r.order.ordered_at} />
                  </Box>
                </Box>
                {r.result && (
                  <Box sx={{ typography: "body2", fontVariantNumeric: "tabular-nums" }}>
                    {r.result.values.map((x, i) => (
                      <span key={x.name}>
                        {i > 0 && " · "}
                        {x.name} {x.value}
                        {x.unit ? ` ${x.unit}` : ""}
                        {x.flag && x.flag !== "normal" && (
                          <Box component="span" sx={{ color: "error.main", fontWeight: 500 }}>
                            {" "}
                            ({x.flag})
                          </Box>
                        )}
                      </span>
                    ))}
                  </Box>
                )}
              </li>
            ))}
          </Box>
        ) : (
          <None>None recorded</None>
        )}
      </Section>,
    );
  }

  if (has("imaging_reports")) {
    panels.push(
      <Section key="imaging" title="Recent imaging reports">
        {data.recent_imaging_reports?.length ? (
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 1.25 } }}>
            {data.recent_imaging_reports.map((r) => (
              <li key={r.id}>
                <Box sx={{ display: "flex", gap: 1, alignItems: "baseline", flexWrap: "wrap" }}>
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    {r.exam_name}
                  </Box>
                  {r.report?.urgent_finding && <StatusMark tone="alert">Urgent finding</StatusMark>}
                  <Box component="span" sx={{ typography: "caption", color: "text.muted" }}>
                    {r.order.number} · <DateTimeText iso={r.report?.recorded_at ?? r.performed_at ?? r.order.ordered_at} />
                  </Box>
                </Box>
                {r.report && <Box sx={{ typography: "body2", whiteSpace: "pre-wrap" }}>{r.report.impression}</Box>}
              </li>
            ))}
          </Box>
        ) : (
          <None>None recorded</None>
        )}
      </Section>,
    );
  }

  if (has("consents")) {
    panels.push(
      <Section key="consents" title="Consents on file" actions={<TabLink tab="consents">All consents</TabLink>}>
        {data.consents_on_file?.length ? (
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 1 } }}>
            {data.consents_on_file.map((c) => (
              <Box component="li" key={c.id} sx={{ display: "flex", gap: 1, alignItems: "baseline", flexWrap: "wrap" }}>
                <StatusMark tone={c.status === "granted" ? "calm" : "alert"}>{consentStatusLabel[c.status]}</StatusMark>
                <span>
                  {consentKindLabel[c.kind]}: {c.procedure}
                </span>
                <Box component="span" sx={{ typography: "caption", color: "text.muted" }}>
                  <DateTimeText iso={c.signed_at} />
                </Box>
              </Box>
            ))}
          </Box>
        ) : (
          <None>None recorded</None>
        )}
      </Section>,
    );
  }

  if (has("balance")) {
    panels.push(
      <Section key="balance" title="Owed to the hospital" actions={<TabLink tab="billing">Billing</TabLink>}>
        <Box sx={{ fontSize: "1.25rem" }}>
          <MoneyText amount={data.outstanding} currency={data.currency} owed strong />
        </Box>
      </Section>,
    );
  }

  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      {has("immunizations") && due.length > 0 && (
        <Notice
          tone={due.some((d) => d.status === "overdue") ? "alert" : "caution"}
          title={`${due.length} vaccination${due.length === 1 ? "" : "s"} due`}
          action={<TabLink tab="vaccinations">Vaccinations</TabLink>}
        >
          {due.map((d, i) => (
            <span key={`${d.schedule.id}-${d.vaccine.id}-${d.dose_number}`}>
              {i > 0 && "; "}
              {d.vaccine.name} dose {d.dose_number} ({doseStatusLabel[d.status].toLowerCase()}, due <DayText day={d.due_on} />)
            </span>
          ))}
        </Notice>
      )}
      {panels.length === 0 ? (
        <Box component="p" sx={{ color: "text.muted", m: 0 }}>
          Your account doesn&apos;t show any clinical sections. The patient&apos;s details are on the Details tab.
        </Box>
      ) : (
        <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { lg: "repeat(2, minmax(0, 1fr))" }, alignItems: "start" }}>
          {panels}
        </Box>
      )}
    </Box>
  );
}

/** Another tab of this chart, as a real link (`?tab=`), so it opens in a new tab too. */
function TabLink({ tab, children }: { tab: string; children: string }) {
  return <TextLink href={`?tab=${tab}`}>{children}</TextLink>;
}

function None({ children }: { children: ReactNode }) {
  return (
    <Box component="p" sx={{ m: 0, color: "text.muted" }}>
      {children}
    </Box>
  );
}

function HistoryGroup({ title, entries, alert }: { title: string; entries: HistoryEntry[]; alert?: boolean }) {
  return (
    <Box sx={{ "& + &": { mt: 1.75 } }}>
      <Box component="h3" sx={{ m: 0, mb: 0.5, typography: "caption", color: "text.muted", fontWeight: 500 }}>
        {title}
      </Box>
      {entries.length ? (
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {entries.map((e) => (
            <li key={e.id}>
              <Box component="span" sx={alert ? { color: "error.main", fontWeight: 500 } : undefined}>
                {e.current.title}
              </Box>
              {e.current.severity && (
                <Box component="span" sx={{ color: "text.secondary" }}>
                  {" "}
                  ({severityLabel[e.current.severity].toLowerCase()})
                </Box>
              )}
            </li>
          ))}
        </Box>
      ) : (
        <None>None recorded</None>
      )}
    </Box>
  );
}

function RunningPrescription({ rx }: { rx: Prescription }) {
  const issued = hospitalDayOf(rx.issued_at);
  return (
    <li>
      <Box sx={{ typography: "caption", color: "text.muted", mb: 0.5 }}>
        {rx.doctor.full_name} · <DayText day={issued} />
      </Box>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {rx.items.map((i) => (
          <li key={i.id}>
            <Box component="span" sx={{ fontWeight: 500 }}>
              {i.medicine.name}
              {i.medicine.strength ? ` ${i.medicine.strength}` : ""}
            </Box>{" "}
            {i.dose}, {i.frequency}
            <Box component="span" sx={{ color: "text.secondary" }}>
              {i.duration_days === null ? (
                " (until reviewed)"
              ) : (
                <>
                  {" "}
                  (until <DayText day={addDays(issued, i.duration_days - 1)} />)
                </>
              )}
            </Box>
          </li>
        ))}
      </Box>
    </li>
  );
}
