"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { usePayer } from "@/api/payers";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import { Button, ErrorNotice, KeyValues, LoadingBlock, PageHeader, Section, StatusMark } from "@/components/ui";
import { payerKindLabel } from "@/lib/labels";
import { PayerDialog } from "./PayersPage";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/** One insurer or company (guide 3.9). */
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
  const [editing, setEditing] = useState(false);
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
        actions={can("payers:manage") && <Button onClick={() => setEditing(true)}>Edit details</Button>}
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
      </Stack>
      {editing && <PayerDialog payer={payer} onClose={() => setEditing(false)} />}
    </>
  );
}
