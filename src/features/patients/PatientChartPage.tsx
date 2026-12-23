"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  Menu,
  MenuItem,
  DateTimeText,
  DayText,
  ErrorNotice,
  Ident,
  KeyValues,
  LoadingBlock,
  Notice,
  Person,
  Section,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  TextLink,
} from "@/components/ui";
import { useSearchParamState } from "@/lib/hooks";
import { sexLabel } from "@/lib/labels";
import { ageText } from "@/lib/time";
import { useHospitalToday } from "@/lib/hooks";
import { AllergyBanner } from "@/features/clinical/AllergyBanner";
import { PatientConsultationsTab } from "@/features/clinical/PatientConsultationsTab";
import { PatientHistoryTab } from "@/features/clinical/PatientHistoryTab";
import { PatientPrescriptionsTab } from "@/features/clinical/PatientPrescriptionsTab";
import { PatientAppointmentsTab } from "@/features/appointments/PatientAppointmentsTab";
import { PatientBillingTab } from "@/features/billing/PatientBillingTab";
import type { Patient } from "@/api/types";
import { usePatient } from "./api";
import { PatientReferralsTab } from "@/features/referrals/PatientReferralsTab";
import { PatientDocumentsTab } from "@/features/documents/PatientDocumentsTab";
import { VitalSignsTab } from "@/features/vitals/VitalSignsTab";
import { VaccinationsTab } from "@/features/vaccinations/VaccinationsTab";
import { ConsentsTab } from "@/features/consents/ConsentsTab";
import { BirthsDeathsTab } from "@/features/vitalRecords/BirthsDeathsTab";
import { usePatientAdmissions } from "@/api/admissions";
import { bedName } from "@/components/inpatient";
import { PatientAdmissionsTab } from "@/features/inpatient/PatientAdmissionsTab";
import { DeathBanner } from "./DeathBanner";
import { AttachmentsTab } from "@/features/attachments/AttachmentsTab";
import { PatientImagingTab } from "@/features/imaging/PatientImagingTab";
import { PatientLabTab } from "@/features/lab/PatientLabTab";
import { UploadAttachmentDialog } from "@/features/attachments/UploadAttachmentDialog";
import UploadFileRounded from "@mui/icons-material/UploadFileRounded";
import { PatientOverviewTab } from "./PatientOverviewTab";
import { ExportRecordDialog } from "./ExportRecordDialog";
import { MergePatientDialog } from "./MergePatientDialog";
import { PatientTexts } from "./PatientTexts";
import Box from "@mui/material/Box";
import EditRounded from "@mui/icons-material/EditRounded";
import FileDownloadRounded from "@mui/icons-material/FileDownloadRounded";
import MergeRounded from "@mui/icons-material/MergeRounded";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";
import EventAvailableRounded from "@mui/icons-material/EventAvailableRounded";
import ReceiptLongRounded from "@mui/icons-material/ReceiptLongRounded";

export function PatientChartPage() {
  return (
    <Guard all={["patients:read"]}>
      <Chart />
    </Guard>
  );
}

function Chart() {
  const { patientId } = useParams<{ patientId: string }>();
  const { can, canAny } = useAuth();
  const { data: patient, error, refetch } = usePatient(patientId);
  const [tab, setTab] = useSearchParamState("tab", "overview");

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!patient) return <LoadingBlock label="Opening the chart" />;

  // Guide 3.2: a merged duplicate keeps nothing of its own (it all moved to the record
  // that stays) and takes no new records: point there and offer no actions.
  if (patient.merged_into) {
    return (
      <>
        <ChartHeader patient={patient} />
        <Notice
          tone="caution"
          sx={{ mt: 3 }}
          title={`Merged into ${patient.merged_into.patient_number}`}
          action={
            <ButtonLink href={`/patients/${patient.merged_into.id}`} size="sm">
              Open {patient.merged_into.patient_number}
            </ButtonLink>
          }
        >
          This patient was registered twice. Everything recorded here moved to{" "}
          {patient.merged_into.full_name} ({patient.merged_into.patient_number})
          {patient.merged_at && (
            <>
              {" "}
              on <DateTimeText iso={patient.merged_at} />
            </>
          )}
          {patient.merged_by && (
            <>
              {" "}
              by <Person person={patient.merged_by} />
            </>
          )}. Use that record from now on.
        </Notice>
        <Box sx={{ mt: 3 }}>
          <Details patient={patient} />
        </Box>
      </>
    );
  }

  // Each tab appears only for people who may read it; every clinical read is audited.
  const tabs = [
    { key: "overview", label: "Overview", show: true },
    { key: "details", label: "Details", show: true },
    { key: "appointments", label: "Appointments", show: can("appointments:read") },
    { key: "history", label: "Medical history", show: can("medical_history:read") },
    { key: "vitals", label: "Vital signs", show: can("vitals:read") },
    { key: "vaccinations", label: "Vaccinations", show: can("immunizations:read") },
    { key: "consents", label: "Consents", show: can("consents:read") },
    { key: "births-deaths", label: "Births and death", show: can("vital_records:read") },
    { key: "files", label: "Files", show: can("attachments:read") },
    { key: "consultations", label: "Consultations", show: can("consultations:read") },
    { key: "prescriptions", label: "Prescriptions", show: can("prescriptions:read") },
    { key: "lab", label: "Lab tests", show: canAny("lab:read", "lab:order", "lab:process", "lab:verify") },
    { key: "imaging", label: "Imaging", show: canAny("imaging:read", "imaging:order", "imaging:perform", "imaging:report") },
    { key: "stays", label: "Hospital stays", show: can("admissions:read") },
    { key: "referrals", label: "Referrals", show: can("consultations:read") },
    { key: "documents", label: "Certificates and letters", show: can("consultations:read") },
    { key: "billing", label: "Billing", show: can("billing:read") },
  ].filter((t) => t.show);
  const current = tabs.some((t) => t.key === tab) ? tab : "overview";

  return (
    <>
      <ChartHeader patient={patient} />
      {can("vital_records:read") && <DeathBanner patientId={patient.id} />}
      {can("medical_history:read") && <AllergyBanner patientId={patient.id} />}

      <Tabs value={current} onValueChange={(v) => setTab(v)} sx={{ mt: 3 }}>
        <TabList label="Patient chart">
          {tabs.map((t) => (
            <Tab key={t.key} value={t.key}>
              {t.label}
            </Tab>
          ))}
        </TabList>
        <TabPanel value="overview">{current === "overview" && <PatientOverviewTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="details">
          <Details patient={patient} />
          <Box sx={{ mt: 2.5 }}>
            <PatientTexts patientId={patient.id} />
          </Box>
        </TabPanel>
        <TabPanel value="appointments">
          {current === "appointments" && <PatientAppointmentsTab patientId={patient.id} />}
        </TabPanel>
        <TabPanel value="history">{current === "history" && <PatientHistoryTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="vitals">
          {current === "vitals" && <VitalSignsTab patientId={patient.id} patientName={patient.full_name} />}
        </TabPanel>
        <TabPanel value="vaccinations">
          {current === "vaccinations" && <VaccinationsTab patientId={patient.id} patientName={patient.full_name} />}
        </TabPanel>
        <TabPanel value="consents">
          {current === "consents" && <ConsentsTab patientId={patient.id} patientName={patient.full_name} />}
        </TabPanel>
        <TabPanel value="births-deaths">{current === "births-deaths" && <BirthsDeathsTab patient={patient} />}</TabPanel>
        <TabPanel value="files">{current === "files" && <AttachmentsTab patientId={patient.id} patientName={patient.full_name} />}</TabPanel>
        <TabPanel value="consultations">
          {current === "consultations" && <PatientConsultationsTab patientId={patient.id} />}
        </TabPanel>
        <TabPanel value="prescriptions">
          {current === "prescriptions" && <PatientPrescriptionsTab patientId={patient.id} />}
        </TabPanel>
        <TabPanel value="lab">{current === "lab" && <PatientLabTab patientId={patient.id} patientName={patient.full_name} />}</TabPanel>
        <TabPanel value="imaging">
          {current === "imaging" && <PatientImagingTab patientId={patient.id} patientName={patient.full_name} />}
        </TabPanel>
        <TabPanel value="stays">{current === "stays" && <PatientAdmissionsTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="referrals">{current === "referrals" && <PatientReferralsTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="documents">{current === "documents" && <PatientDocumentsTab patientId={patient.id} />}</TabPanel>
        <TabPanel value="billing">{current === "billing" && <PatientBillingTab patientId={patient.id} />}</TabPanel>
      </Tabs>
    </>
  );
}

function ChartHeader({ patient }: { patient: Patient }) {
  const { can } = useAuth();
  const today = useHospitalToday();
  const [dialog, setDialog] = useState<"export" | "merge" | "upload" | null>(null);
  const stay = usePatientAdmissions(patient.merged_into ? null : patient.id).data?.find((a) => a.status === "admitted");
  const facts = [
    sexLabel[patient.sex],
    ageText(patient, today),
    patient.blood_group ? `Blood group ${patient.blood_group}` : null,
    patient.phone,
  ].filter(Boolean) as string[];

  return (
    <Box
      component="header"
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 2,
        borderBottom: 1,
        borderColor: "divider",
        pb: 2.5,
      }}
    >
      <Box sx={{ minWidth: "0px" }}>
        <Ident copy sx={{ fontSize: "1.075rem", lineHeight: "1.5rem", color: "text.secondary" }}>
          {patient.patient_number}
        </Ident>
        <Box
          component="h1"
          sx={{ mt: 0.25, fontSize: "1.75rem", lineHeight: "2.2rem", letterSpacing: "-0.01em", fontWeight: 500 }}
        >
          {patient.full_name}
        </Box>
        <Box
          component="ul"
          sx={{
            mt: 0.75,
            display: "flex",
            flexWrap: "wrap",
            columnGap: 2,
            rowGap: 0.5,
            fontSize: "0.875rem",
            lineHeight: "1.3rem",
            color: "text.secondary",
          }}
        >
          {facts.map((f) => (
            <Box component="li" key={f} sx={{ fontVariantNumeric: "tabular-nums" }}>
              {f}
            </Box>
          ))}
        </Box>
        {stay && (
          <Box sx={{ mt: 0.75, typography: "body2" }}>
            In hospital{stay.bed ? `: ${bedName(stay.bed)}` : ""} (<TextLink href={`/admissions/${stay.id}`}>{stay.number}</TextLink>)
          </Box>
        )}
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, "&:empty": { display: "none" } }}>
        {!patient.merged_into && can("appointments:manage") && (
          <ButtonLink
            href={`/appointments/new?patient=${patient.id}`}
            icon={<EventAvailableRounded sx={{ fontSize: 16 }} />}
          >
            Book appointment
          </ButtonLink>
        )}
        {!patient.merged_into && can("billing:collect") && (
          <ButtonLink
            href={`/billing/invoices/new?patient=${patient.id}`}
            icon={<ReceiptLongRounded sx={{ fontSize: 16 }} />}
          >
            New invoice
          </ButtonLink>
        )}
        {!patient.merged_into && can("patients:manage") && (
          <ButtonLink href={`/patients/${patient.id}/edit`} icon={<EditRounded sx={{ fontSize: 16 }} />}>
            Edit details
          </ButtonLink>
        )}
        {!patient.merged_into && (can("patients:export") || can("patients:merge") || can("attachments:write")) && (
          <Menu
            trigger={
              <Button variant="secondary" icon={<MoreHorizRounded sx={{ fontSize: 16 }} />}>
                More
              </Button>
            }
          >
            {can("attachments:write") && (
              <MenuItem icon={<UploadFileRounded sx={{ fontSize: 18 }} />} onSelect={() => setDialog("upload")}>
                Upload a file
              </MenuItem>
            )}
            {can("patients:export") && (
              <MenuItem icon={<FileDownloadRounded sx={{ fontSize: 18 }} />} onSelect={() => setDialog("export")}>
                Export record
              </MenuItem>
            )}
            {can("patients:merge") && (
              <MenuItem icon={<MergeRounded sx={{ fontSize: 18 }} />} onSelect={() => setDialog("merge")} danger>
                Merge into another patient
              </MenuItem>
            )}
          </Menu>
        )}
      </Box>
      {can("patients:export") && (
        <ExportRecordDialog open={dialog === "export"} onOpenChange={(o) => setDialog(o ? "export" : null)} patient={patient} />
      )}
      {can("attachments:write") && (
        <UploadAttachmentDialog
          open={dialog === "upload"}
          onOpenChange={(o) => setDialog(o ? "upload" : null)}
          patientId={patient.id}
          patientName={patient.full_name}
        />
      )}
      {can("patients:merge") && (
        <MergePatientDialog open={dialog === "merge"} onOpenChange={(o) => setDialog(o ? "merge" : null)} duplicate={patient} />
      )}
    </Box>
  );
}

function Details({ patient }: { patient: Patient }) {
  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { lg: "repeat(2, minmax(0, 1fr))" } }}>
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
                  {patient.dob_is_estimated && (
                    <Box
                      component="span"
                      sx={{ ml: 0.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}
                    >
                      (estimated)
                    </Box>
                  )}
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
            { label: "Text reminders", value: patient.sms_reminders ? "Yes" : "No, don't text" },
            { label: "Email", value: patient.email },
            { label: "Address", value: patient.address, wide: true },
            {
              label: "Emergency contact",
              wide: true,
              value: patient.emergency_contact_name ? (
                <>
                  {patient.emergency_contact_name}
                  {patient.emergency_contact_relationship && (
                    <Box component="span" sx={{ color: "text.secondary" }}>
                      {" "}
                      ({patient.emergency_contact_relationship})
                    </Box>
                  )}
                  {patient.emergency_contact_phone && (
                    <Box component="span" sx={{ display: "block", fontVariantNumeric: "tabular-nums" }}>
                      {patient.emergency_contact_phone}
                    </Box>
                  )}
                </>
              ) : null,
            },
          ]}
        />
      </Section>
    </Box>
  );
}
