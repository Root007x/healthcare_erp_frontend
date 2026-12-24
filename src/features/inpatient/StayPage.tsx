"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useAdmission } from "@/api/admissions";
import type { Admission } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { AdmissionStatusMark, bedName } from "@/components/inpatient";
import { LostWriteNotice } from "@/components/orders/LostWriteNotice";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateTimeText,
  ErrorNotice,
  KeyValues,
  LoadingBlock,
  Menu,
  MenuItem,
  Notice,
  PageHeader,
  PatientIdentity,
  Person,
  Section,
  Tab,
  Table,
  TabList,
  TabPanel,
  Tabs,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { useSearchParamState } from "@/lib/hooks";
import { dischargeOutcomeLabel } from "@/lib/labels";
import { AccountTab } from "./AccountTab";
import { hasSignedSummary, useDischargeSummary } from "./api";
import { FluidsTab } from "./FluidsTab";
import { MedicinesTab } from "./MedicinesTab";
import { NotesTab } from "./NotesTab";
import { SummaryTab } from "./SummaryTab";
import { TestsTab } from "./TestsTab";
import { CancelStayDialog, DischargeDialog, MoveDialog } from "./StayDialogs";
import Box from "@mui/material/Box";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";

/** One hospital stay (guide 3.15, `admissions:read`): where the patient is and was. */
export function StayPage() {
  return (
    <Guard all={["admissions:read"]}>
      <Stay />
    </Guard>
  );
}

function Stay() {
  const { admissionId } = useParams<{ admissionId: string }>();
  const { can, doctorId } = useAuth();
  const { data: stay, error, refetch } = useAdmission(admissionId);
  const [dialog, setDialog] = useState<"move" | "discharge" | "cancel" | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [tab, setTab] = useSearchParamState("tab", "stay");
  // Read only for a doctor who could write it: every read is audited.
  const writes = !!doctorId && can("consultations:write") && can("inpatient_care:read");
  const summary = useDischargeSummary(admissionId, writes && stay?.status === "discharged");

  if (error && !stay) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!stay) return <LoadingBlock label="Opening the stay" />;

  // Each tab appears only for people who may read it.
  const tabs = [
    { key: "stay", label: "Stay", show: true },
    { key: "notes", label: "Notes", show: can("inpatient_care:read") },
    { key: "medicines", label: "Medicines", show: can("inpatient_care:read") },
    { key: "fluids", label: "Fluids", show: can("inpatient_care:read") },
    { key: "tests", label: "Tests and imaging", show: can("lab:read") || can("imaging:read") },
    { key: "summary", label: "Discharge summary", show: can("inpatient_care:read") && stay.status !== "cancelled" },
    { key: "account", label: "Account", show: can("billing:read") },
  ].filter((t) => t.show);
  const current = tabs.some((t) => t.key === tab) ? tab : "stay";
  const manages = can("admissions:manage") && stay.status === "admitted";
  const close = () => setDialog(null);
  const unsigned = writes && stay.status === "discharged" && summary.data !== undefined && !hasSignedSummary(summary.data);
  return (
    <>
      <PageHeader
        title={stay.number}
        back={{ href: "/admissions", label: "Admissions" }}
        meta={
          <>
            <AdmissionStatusMark status={stay.status} />
            {stay.bed && <span>{bedName(stay.bed)}</span>}
            <span>Under {stay.doctor.full_name}</span>
          </>
        }
        actions={
          manages ? (
            <>
              <Button onClick={() => setDialog("move")}>Move to another bed</Button>
              <Button variant="primary" onClick={() => setDialog("discharge")}>
                Discharge
              </Button>
              <Menu
                trigger={
                  <Button variant="secondary" icon={<MoreHorizRounded sx={{ fontSize: 16 }} />}>
                    More
                  </Button>
                }
              >
                <MenuItem danger onSelect={() => setDialog("cancel")}>
                  Cancel admission
                </MenuItem>
              </Menu>
            </>
          ) : undefined
        }
      />
      {error && <ErrorNotice compact error={error} onRetry={() => refetch()} sx={{ mb: 2 }} />}
      {lost && (
        <Box sx={{ mb: 2 }}>
          <LostWriteNotice what={lost} onDismiss={() => setLost(null)} />
        </Box>
      )}
      <PatientIdentity
        size="lg"
        heading="h2"
        patient={stay.patient}
        href={can("patients:read") ? `/patients/${stay.patient.id}` : undefined}
        sx={{ mb: 2.5 }}
      />
      {unsigned && current !== "summary" && (
        <Notice
          tone="caution"
          title="Discharged without a signed discharge summary"
          sx={{ mb: 2.5 }}
          action={
            <Button size="sm" onClick={() => setTab("summary")}>
              {summary.data ? "Open the summary" : "Write the summary"}
            </Button>
          }
        >
          It prints for the patient once a doctor signs it.
        </Notice>
      )}
      <Tabs value={current} onValueChange={(v) => setTab(v)}>
        <TabList label="Hospital stay">
          {tabs.map((t) => (
            <Tab key={t.key} value={t.key}>
              {t.label}
            </Tab>
          ))}
        </TabList>
        <TabPanel value="stay">
          <StayDetails stay={stay} />
        </TabPanel>
        <TabPanel value="notes">{current === "notes" && <NotesTab admission={stay} />}</TabPanel>
        <TabPanel value="medicines">{current === "medicines" && <MedicinesTab admission={stay} />}</TabPanel>
        <TabPanel value="fluids">{current === "fluids" && <FluidsTab admission={stay} />}</TabPanel>
        <TabPanel value="tests">{current === "tests" && <TestsTab admission={stay} />}</TabPanel>
        <TabPanel value="summary">{current === "summary" && <SummaryTab admission={stay} />}</TabPanel>
        <TabPanel value="account">{current === "account" && <AccountTab admissionId={stay.id} />}</TabPanel>
      </Tabs>

      {dialog === "move" && <MoveDialog admission={stay} onClose={close} onLost={setLost} />}
      {dialog === "discharge" && <DischargeDialog admission={stay} onClose={close} onLost={setLost} />}
      {dialog === "cancel" && <CancelStayDialog admission={stay} onClose={close} onLost={setLost} />}
    </>
  );
}

function StayDetails({ stay }: { stay: Admission }) {
  return (
    <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
      <Section title="Stay">
        <KeyValues
          items={[
            {
              label: "Admitted",
              value: (
                <>
                  <DateTimeText iso={stay.admitted_at} /> by <Person person={stay.admitted_by} />
                </>
              ),
            },
            { label: "Doctor in charge", value: stay.doctor.full_name },
            ...(stay.discharged_at && stay.discharged_by
              ? [
                  {
                    label: "Discharged",
                    value: (
                      <>
                        <DateTimeText iso={stay.discharged_at} /> by <Person person={stay.discharged_by} />
                      </>
                    ),
                  },
                  { label: "Outcome", value: stay.outcome ? dischargeOutcomeLabel[stay.outcome] : null },
                ]
              : []),
            ...(stay.cancelled_at && stay.cancelled_by
              ? [
                  {
                    label: "Cancelled",
                    value: (
                      <>
                        <DateTimeText iso={stay.cancelled_at} /> by <Person person={stay.cancelled_by} />
                      </>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Section>
      <Section title="Beds" description="The day of a move is charged on the new bed.">
        <Table label="Beds of this stay">
          <THead>
            <tr>
              <TH>Bed</TH>
              <TH>From</TH>
              <TH>To</TH>
              <TH>Recorded by</TH>
            </tr>
          </THead>
          <TBody>
            {stay.stays.map((s) => (
              <TR key={s.started_at + s.bed.id}>
                <TD sx={{ fontWeight: 500 }}>{bedName(s.bed)}</TD>
                <TD>
                  <DateTimeText iso={s.started_at} />
                </TD>
                <TD>{s.ended_at ? <DateTimeText iso={s.ended_at} /> : "In this bed now"}</TD>
                <TD>
                  <Person person={s.started_by} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Section>
    </Box>
  );
}
