"use client";

import { ADMISSIONS_PAGE, useAdmissions, useWards } from "@/api/admissions";
import { useDoctors } from "@/api/lookups";
import type { AdmissionStatus } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { AdmissionStatusMark, bedName } from "@/components/inpatient";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  LoadingBlock,
  PageHeader,
  Pagination,
  Select,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  Toolbar,
  TR,
  fieldAria,
} from "@/components/ui";
import { useOffset, useSearchParamState } from "@/lib/hooks";
import { admissionStatusLabel, dischargeOutcomeLabel, options } from "@/lib/labels";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

/** Patients in hospital, and past stays (guide 3.15, `admissions:read`), newest first. */
export function AdmissionsPage() {
  return (
    <Guard all={["admissions:read"]}>
      <Admissions />
    </Guard>
  );
}

function Admissions() {
  const { can, doctorId } = useAuth();
  const [statusParam, setStatus] = useSearchParamState("status", "admitted");
  const [ward, setWard] = useSearchParamState("ward");
  const [doctor, setDoctor] = useSearchParamState("doctor");
  const [offset, setOffset] = useOffset();
  const status = statusParam in admissionStatusLabel ? (statusParam as AdmissionStatus) : "";
  // The ward filter means "in one of its beds now", so it only narrows current patients.
  const byWard = status === "admitted";
  const wards = useWards();
  const doctors = useDoctors();
  const { data, error, isPending, isFetching, refetch } = useAdmissions({ status, ward_id: byWard ? ward : "", doctor_id: doctor, offset });

  return (
    <>
      <PageHeader
        title="Admissions"
        description="Patients in hospital now, and past stays."
        actions={
          <>
            <ButtonLink href="/wards">Bed board</ButtonLink>
            {can("admissions:manage") && (
              <ButtonLink variant="primary" href="/admissions/new" icon={<AddRounded sx={{ fontSize: 18 }} />}>
                Admit a patient
              </ButtonLink>
            )}
          </>
        }
      />
      <Toolbar>
        <Field label="Show" htmlFor="adm-status">
          <Select {...fieldAria("adm-status")} value={status || "all"} onChange={(e) => setStatus(e.target.value, { offset: null })} sx={{ width: 180 }}>
            {options(admissionStatusLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
            <option value="all">Every stay</option>
          </Select>
        </Field>
        {byWard && (
          <Field label="Ward" htmlFor="adm-ward">
            <Select {...fieldAria("adm-ward")} value={ward} onChange={(e) => setWard(e.target.value || null, { offset: null })} sx={{ width: 200 }}>
              <option value="">Every ward</option>
              {(wards.data ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {can("staff:read") && (
          <Field label="Doctor in charge" htmlFor="adm-doctor">
            <Select {...fieldAria("adm-doctor")} value={doctor} onChange={(e) => setDoctor(e.target.value || null, { offset: null })} sx={{ width: 240 }}>
              <option value="">Any doctor</option>
              {doctorId && <option value={doctorId}>My patients</option>}
              {(doctors.data ?? [])
                .filter((d) => d.id !== doctorId)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
      </Toolbar>

      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading admissions" />
      ) : data.items.length === 0 ? (
        <EmptyState title={status === "admitted" ? "No patients here" : "No stays here"}>
          {ward || doctor ? "None match these filters." : status === "admitted" ? "Nobody is in hospital now." : "None recorded."}
        </EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {error && <ErrorNotice compact error={error} onRetry={() => refetch()} sx={{ mb: 2 }} />}
          <Table label="Admissions">
            <THead>
              <tr>
                <TH>Stay</TH>
                <TH>Patient</TH>
                <TH>Bed</TH>
                <TH>Doctor in charge</TH>
                <TH>Admitted</TH>
                {status !== "admitted" && <TH>Status</TH>}
              </tr>
            </THead>
            <TBody>
              {data.items.map((a) => (
                <TR key={a.id} muted={a.status === "cancelled"}>
                  <TD sx={{ whiteSpace: "nowrap" }}>
                    <TextLink href={`/admissions/${a.id}`}>{a.number}</TextLink>
                  </TD>
                  <TD>
                    <Box sx={{ fontWeight: 500 }}>{a.patient.full_name}</Box>
                    <Ident sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>{a.patient.patient_number}</Ident>
                  </TD>
                  <TD>{a.bed ? bedName(a.bed) : <Box sx={{ color: "text.muted" }}>Left</Box>}</TD>
                  <TD>{a.doctor.full_name}</TD>
                  <TD>
                    <DateTimeText iso={a.admitted_at} />
                  </TD>
                  {status !== "admitted" && (
                    <TD>
                      <AdmissionStatusMark status={a.status} />
                      {a.discharged_at && (
                        <Box sx={{ mt: 0.5, typography: "caption", color: "text.secondary" }}>
                          {a.outcome && `${dischargeOutcomeLabel[a.outcome]}, `}
                          <DateTimeText iso={a.discharged_at} />
                        </Box>
                      )}
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={ADMISSIONS_PAGE} total={data.total} onChange={setOffset} noun="stays" />
        </Box>
      )}
    </>
  );
}
