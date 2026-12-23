"use client";

import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { Dispensation } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateTimeText,
  DayText,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  MoneyText,
  OverriddenWarnings,
  PageHeader,
  Person,
  Section,
  StatusMark,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { config } from "@/config";
import { usePatient } from "@/features/patients/api";
import { useHandover } from "./api";
import { ReturnDialog } from "./ReturnDialog";
import { MedicineName, qty } from "./shared";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import UndoRounded from "@mui/icons-material/UndoRounded";

/**
 * One handover (a prescription's dispensing or a counter sale, guide 3.10): which batches
 * it came from, what has come back, and taking more back. Reading it is audited; one
 * against a prescription also needs `prescriptions:read` (the server says so in a 403).
 */
export function HandoverPage() {
  return (
    <Guard all={["pharmacy:read"]}>
      <Handover />
    </Guard>
  );
}

function Handover() {
  const { dispensationId } = useParams<{ dispensationId: string }>();
  const { data: d, error, refetch } = useHandover(dispensationId);
  if (error && !d) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!d) return <LoadingBlock label="Opening the handover" />;
  return <HandoverView d={d} />;
}

function HandoverView({ d }: { d: Dispensation }) {
  const { can } = useAuth();
  const [returning, setReturning] = useState(false);
  const patient = usePatient(d.patient_id, { enabled: can("patients:read") }).data;
  const sale = d.prescription_id === null && d.admission_id === null;
  const leftToReturn = d.items.reduce((s, l) => s + l.quantity - l.returned, 0);

  let source: ReactNode = null;
  if (d.prescription_id) {
    source = (
      <TextLink href={`/pharmacy/dispense/${d.prescription_id}`}>Open the prescription&apos;s dispensing</TextLink>
    );
  } else if (d.admission_id) source = can("admissions:read") ? <TextLink href={`/admissions/${d.admission_id}`}>Open the hospital stay</TextLink> : null;

  return (
    <>
      <PageHeader
        back={d.admission_id ? { href: "/pharmacy/ward", label: "Ward supply" } : { href: "/pharmacy/dispense", label: "Dispensing" }}
        title={sale ? "Counter sale" : d.admission_id ? "Ward supply" : "Medicines handed over"}
        meta={
          <>
            <span>
              <DateTimeText iso={d.dispensed_at} /> by <Person person={d.dispensed_by} />
            </span>
            {patient && (
              <span>
                {patient.full_name} <Ident>{patient.patient_number}</Ident>
              </span>
            )}
            {source}
          </>
        }
        actions={
          can("pharmacy:dispense") ? (
            <Button
              icon={<UndoRounded sx={{ fontSize: 16 }} />}
              disabledReason={leftToReturn === 0 ? "Everything handed over has already come back." : null}
              onClick={() => setReturning(true)}
            >
              Take medicines back
            </Button>
          ) : null
        }
      />

      <Stack spacing={2.5}>
        <OverriddenWarnings reason={d.override_reason} warnings={d.overridden_warnings} who="Sold" />

        <Section
          title="Handed over"
          description={
            <>
              Billed on invoice{" "}
              {can("billing:read") ? (
                <TextLink href={`/billing/invoices/${d.invoice.id}`}>
                  <Ident>{d.invoice.number}</Ident>
                </TextLink>
              ) : (
                <Ident>{d.invoice.number}</Ident>
              )}{" "}
              for <MoneyText amount={d.invoice.total} currency={config.currency} />.
            </>
          }
        >
          <Table label="Lines handed over">
            <THead>
              <tr>
                <TH>Medicine</TH>
                <TH>Batch</TH>
                <TH>Expiry date</TH>
                <TH align="right">Units</TH>
                <TH align="right">Came back</TH>
              </tr>
            </THead>
            <TBody>
              {d.items.map((l) => (
                <TR key={l.id}>
                  <TD>
                    <MedicineName medicine={l.medicine} generic={false} />
                  </TD>
                  <TD>
                    <Ident>{l.batch_number}</Ident>
                  </TD>
                  <TD>
                    <DayText day={l.expiry_date} />
                  </TD>
                  <TD align="right">{qty(l.quantity)}</TD>
                  <TD align="right">
                    {l.returned === 0 ? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    ) : l.returned === l.quantity ? (
                      <StatusMark tone="muted">{`All ${qty(l.returned)}`}</StatusMark>
                    ) : (
                      qty(l.returned)
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Section>

        <Section title="Returns" description="Oldest first. Returned units don't make a prescription dispensable again.">
          {d.returns.length === 0 ? (
            <EmptyState title="Nothing has come back" sx={{ py: 3 }} />
          ) : (
            <Table label="Returns">
              <THead>
                <tr>
                  <TH>Number</TH>
                  <TH>What came back</TH>
                  <TH>Reason</TH>
                  <TH>Recorded</TH>
                  <TH align="right">Off the bill</TH>
                </tr>
              </THead>
              <TBody>
                {d.returns.map((r) => (
                  <TR key={r.id}>
                    <TD>
                      <Ident>{r.number}</Ident>
                    </TD>
                    <TD>
                      {r.items.map((l) => (
                        <Box key={l.dispensation_item_id}>
                          {qty(l.quantity)} × {l.medicine.name}
                          {l.medicine.strength ? ` ${l.medicine.strength}` : ""}{" "}
                          <Box component="span" sx={{ color: "text.muted", typography: "caption" }}>
                            batch {l.batch_number}
                            {!l.resellable && ", written off"}
                          </Box>
                        </Box>
                      ))}
                    </TD>
                    <TD sx={{ maxWidth: 280 }}>{r.reason}</TD>
                    <TD>
                      <DateTimeText iso={r.returned_at} />
                      <Box sx={{ typography: "caption", color: "text.muted" }}>
                        <Person person={r.returned_by} />
                      </Box>
                    </TD>
                    <TD align="right">
                      <MoneyText amount={r.amount} currency={config.currency} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Section>
      </Stack>

      <ReturnDialog handover={returning ? d : null} onClose={() => setReturning(false)} />
    </>
  );
}
