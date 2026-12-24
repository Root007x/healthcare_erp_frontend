"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { useOpenClaims, usePayer } from "@/api/payers";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { Button, ErrorNotice, KeyValues, LoadingBlock, PageHeader, Section, StatusMark } from "@/components/ui";
import { payerKindLabel } from "@/lib/labels";
import { OpenClaimsSection, PayerPaymentsSection, RecordPaymentDialog, StatementSection } from "./payerPayments";
import { PayerDialog } from "./PayersPage";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/** One insurer or company: what it owes, what it paid (guide 3.9). */
export function PayerPage() {
  return (
    <Guard all={["payers:read"]}>
      <PayerDetail />
    </Guard>
  );
}

function PayerDetail() {
  const { payerId } = useParams<{ payerId: string }>();
  const { can } = useAuth();
  const { data: payer, error, refetch } = usePayer(payerId);
  const open = useOpenClaims(payerId);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const back = { href: "/billing/payers", label: "Insurers and companies" };

  if (error && !payer)
    return (
      <>
        <PageHeader title="Insurer or company" back={back} />
        <ErrorNotice error={error} onRetry={() => refetch()} />
      </>
    );
  if (!payer) return <LoadingBlock label="Opening the payer" />;

  return (
    <>
      <PageHeader
        back={back}
        title={payer.name}
        meta={
          <>
            {!payer.is_active && <StatusMark tone="muted">Inactive</StatusMark>}
            <span>{payerKindLabel[payer.kind]}</span>
          </>
        }
        actions={
          <>
            {can("payers:manage") && <Button onClick={() => setEditing(true)}>Edit details</Button>}
            {can("claims:settle") && (
              <Button variant="primary" onClick={() => setPaying(true)} disabledReason={open.data?.length === 0 ? "It has no open claims." : null}>
                Record a payment
              </Button>
            )}
          </>
        }
      />
      <Stack spacing={2.5}>
        <Section title="Contact">
          <KeyValues
            columns={3}
            items={[
              { label: "Contact person", value: payer.contact_person },
              { label: "Phone", value: payer.phone },
              { label: "Email", value: payer.email },
              { label: "Address", value: payer.address && <Box sx={{ whiteSpace: "pre-line" }}>{payer.address}</Box>, wide: true },
            ]}
          />
        </Section>
        <OpenClaimsSection payer={payer} />
        {can("claims:settle") && <StatementSection payer={payer} />}
        <PayerPaymentsSection payer={payer} />
      </Stack>
      {paying && <RecordPaymentDialog payer={payer} onClose={() => setPaying(false)} />}
      {editing && <PayerDialog payer={payer} onClose={() => setEditing(false)} />}
    </>
  );
}
