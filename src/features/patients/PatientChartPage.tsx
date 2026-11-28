"use client";

import { useParams } from "next/navigation";
import { CalendarPlus, Pencil, ReceiptText } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  DateTimeText,
  DayText,
  ErrorNotice,
  Ident,
  KeyValues,
  LoadingBlock,
  Section,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from "@/components/ui";
import { useSearchParamState } from "@/lib/hooks";
import { sexLabel } from "@/lib/labels";
import { AllergyBanner } from "@/features/clinical/AllergyBanner";
import { PatientConsultationsTab } from "@/features/clinical/PatientConsultationsTab";
import { PatientHistoryTab } from "@/features/clinical/PatientHistoryTab";
import { PatientPrescriptionsTab } from "@/features/clinical/PatientPrescriptionsTab";
import { PatientAppointmentsTab } from "@/features/appointments/PatientAppointmentsTab";
import { PatientBillingTab } from "@/features/billing/PatientBillingTab";
import type { Patient } from "@/api/types";
import { usePatient } from "./api";

export function PatientChartPage() {
  return (
    <Guard all={["patients:read"]}>
      <Chart />
    </Guard>
  );
}

function Chart() {
  const { patientId } = useParams<{ patientId: string }>();
  const { can } = useAuth();
  const { data: patient, error, refetch } = usePatient(patientId);
  const [tab, setTab] = useSearchParamState("tab", "details");

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!patient) return <LoadingBlock label="Opening the chart" />;

  // Each tab appears only for people who may read it; every clinical read is audited.
  const tabs = [
    { key: "details", label: "Details", show: true },
    { key: "appointments", label: "Appointments", show: can("appointments:read") },
    { key: "history", label: "Medical history", show: can("medical_history:read") },
    { key: "consultations", label: "Consultations", show: can("consultations:read") },
    { key: "prescriptions", label: "Prescriptions", show: can("prescriptions:read") },
    { key: "billing", label: "Billing", show: can("billing:read") },
  ].filter((t) => t.show);
  const current = tabs.some((t) => t.key === tab) ? tab : "details";

  return (
    <>
      <ChartHeader patient={patient} />
      {can("medical_history:read") && <AllergyBanner patientId={patient.id} />}

      <Tabs value={current} onValueChange={(v) => setTab(v)} className="mt-6">
        <TabList label="Patient chart">
          {tabs.map((t) => (
            <Tab key={t.key} value={t.key}>
              {t.label}
            </Tab>
          ))}
        </TabList>
        <TabPanel value="details">
          <Details patient={patient} />
        </TabPanel>
        <TabPanel value="appointments">{current === "appointments" && <PatientAppointmentsTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="history">{current === "history" && <PatientHistoryTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="consultations">{current === "consultations" && <PatientConsultationsTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="prescriptions">{current === "prescriptions" && <PatientPrescriptionsTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="billing">{current === "billing" && <PatientBillingTab patientId={patient.id} />}</TabPanel>
      </Tabs>
    </>
  );
}

function ChartHeader({ patient }: { patient: Patient }) {
  const { can } = useAuth();
  const facts = [
    sexLabel[patient.sex],
    patient.age !== null ? `${patient.age} years${patient.dob_is_estimated ? " (estimated)" : ""}` : null,
    patient.blood_group ? `Blood group ${patient.blood_group}` : null,
    patient.phone,
  ].filter(Boolean) as string[];

  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
      <div className="min-w-0">
        <Ident copy className="text-[1.05rem] text-ink-2">
          {patient.patient_number}
        </Ident>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-[-0.01em]">{patient.full_name}</h1>
        <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
          {facts.map((f) => (
            <li key={f} className="tabular">
              {f}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        {can("appointments:manage") && (
          <ButtonLink href={`/appointments/new?patient=${patient.id}`} icon={<CalendarPlus className="size-4" />}>
            Book appointment
          </ButtonLink>
        )}
        {can("billing:collect") && (
          <ButtonLink href={`/billing/invoices/new?patient=${patient.id}`} icon={<ReceiptText className="size-4" />}>
            New invoice
          </ButtonLink>
        )}
        {can("patients:manage") && (
          <ButtonLink href={`/patients/${patient.id}/edit`} icon={<Pencil className="size-4" />}>
            Edit details
          </ButtonLink>
        )}
      </div>
    </header>
  );
}

function Details({ patient }: { patient: Patient }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section title="Identity">
        <KeyValues
          items={[
            { label: "Full name", value: patient.full_name },
            { label: "Sex", value: sexLabel[patient.sex] },
            {
              label: "Date of birth",
              value: patient.date_of_birth ? (
                <>
                  <DayText day={patient.date_of_birth} long />
                  {patient.dob_is_estimated && <span className="ml-1 text-sm text-ink-3">(estimated)</span>}
                </>
              ) : null,
            },
            { label: "Blood group", value: patient.blood_group },
            { label: "National ID", value: patient.national_id ? <Ident>{patient.national_id}</Ident> : null },
            { label: "Registered", value: <DateTimeText iso={patient.created_at} /> },
          ]}
        />
      </Section>
      <Section title="Contact">
        <KeyValues
          items={[
            { label: "Phone", value: patient.phone },
            { label: "Email", value: patient.email },
            { label: "Address", value: patient.address, wide: true },
            {
              label: "Emergency contact",
              wide: true,
              value: patient.emergency_contact_name ? (
                <>
                  {patient.emergency_contact_name}
                  {patient.emergency_contact_relationship && (
                    <span className="text-ink-2"> ({patient.emergency_contact_relationship})</span>
                  )}
                  {patient.emergency_contact_phone && <span className="block tabular">{patient.emergency_contact_phone}</span>}
                </>
              ) : null,
            },
          ]}
        />
      </Section>
    </div>
  );
}
