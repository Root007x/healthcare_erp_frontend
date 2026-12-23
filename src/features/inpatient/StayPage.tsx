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
  PageHeader,
  PatientIdentity,
  Person,
  Section,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { dischargeOutcomeLabel } from "@/lib/labels";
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
  const { can } = useAuth();
  const { data: stay, error, refetch } = useAdmission(admissionId);
  const [dialog, setDialog] = useState<"move" | "discharge" | "cancel" | null>(null);
  const [lost, setLost] = useState<string | null>(null);

  if (error && !stay) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!stay) return <LoadingBlock label="Opening the stay" />;

  const manages = can("admissions:manage") && stay.status === "admitted";
  const close = () => setDialog(null);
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
      <StayDetails stay={stay} />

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
