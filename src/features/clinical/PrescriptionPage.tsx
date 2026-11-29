"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Pill, Printer } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DateTimeText,
  ErrorNotice,
  Ident,
  LoadingBlock,
  Notice,
  Person,
  Section,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { config } from "@/config";
import { useDispensingStatus, usePrescription } from "@/api/prescriptions";
import { isForbidden } from "./api";
import {
  CancelPrescriptionDialog,
  DispensingTable,
  PrescriptionItemsTable,
  PrescriptionStatusMark,
} from "./shared";

/**
 * The shell's sidebar and top bar aren't marked for print, so hide them here while this
 * page is open. Everything of ours that shouldn't print carries `print:hidden`.
 */
const PRINT_CSS = `
@media print {
  @page { margin: 14mm; }
  html, body { background: #fff !important; }
  body aside, body header.sticky, [data-sonner-toaster] { display: none !important; }
  main#main { max-width: none !important; padding: 0 !important; margin: 0 !important; }
}
`;

export function PrescriptionPage() {
  return (
    <Guard all={["prescriptions:read"]}>
      <PrescriptionView />
    </Guard>
  );
}

function PrescriptionView() {
  const { prescriptionId } = useParams<{ prescriptionId: string }>();
  const { user, can, canAll } = useAuth();
  const { data: rx, error, refetch } = usePrescription(prescriptionId);
  const showDispensing = canAll("pharmacy:read", "prescriptions:read");
  const dispensing = useDispensingStatus(prescriptionId, showDispensing);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!rx) return <LoadingBlock label="Loading the prescription" />;

  const cancelled = rx.status === "cancelled";
  const canCancel = !cancelled && can("prescriptions:write") && !!user && rx.issued_by.id === user.id;
  const canDispense = !cancelled && can("pharmacy:dispense");

  return (
    <>
      <style>{PRINT_CSS}</style>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        {can("patients:read") ? (
          <Link href={`/patients/${rx.patient.id}?tab=prescriptions`} className="text-sm text-ink-2 hover:text-ink">
            Back to {rx.patient.full_name}&rsquo;s chart
          </Link>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          {canCancel && (
            <Button variant="quiet-danger" onClick={() => setCancelOpen(true)}>
              Cancel prescription
            </Button>
          )}
          {canDispense && (
            <ButtonLink href={`/pharmacy/dispense/${rx.id}`} icon={<Pill className="size-4" />}>
              Dispense
            </ButtonLink>
          )}
          <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
            Print
          </Button>
        </div>
      </div>

      <article
        aria-labelledby="rx-title"
        className="rounded-lg border border-rule bg-surface px-5 py-6 sm:px-8 print:rounded-none print:border-0 print:p-0"
      >
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-rule-strong pb-4">
          <div>
            <p className="text-sm font-semibold text-ink-2">{config.hospitalName}</p>
            <h1 id="rx-title" className="mt-0.5 text-2xl font-semibold tracking-[-0.01em]">
              Prescription
            </h1>
            <p className="mt-1 text-sm text-ink-2">
              Issued <DateTimeText iso={rx.issued_at} />
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-ink-3">Prescription ID</p>
            <Ident copy className="text-lg font-medium text-ink">
              {rx.id}
            </Ident>
            <div className="mt-1 flex justify-end">
              <PrescriptionStatusMark status={rx.status} />
            </div>
          </div>
        </header>

        {cancelled && rx.cancellation && (
          <Notice tone="alert" className="mt-4" title="Cancelled: this prescription can't be dispensed">
            Cancelled by <Person person={rx.cancellation.cancelled_by} /> on{" "}
            <DateTimeText iso={rx.cancellation.cancelled_at} />. Reason: {rx.cancellation.reason}
          </Notice>
        )}

        <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <dt className="text-xs text-ink-3">Patient</dt>
            <dd className="mt-0.5">
              <span className="font-semibold">{rx.patient.full_name}</span>{" "}
              <Ident className="text-ink-2">{rx.patient.patient_number}</Ident>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-3">Doctor</dt>
            <dd className="mt-0.5 font-semibold">{rx.doctor.full_name}</dd>
          </div>
        </dl>

        <div className="mt-6">
          <h2 className="mb-2 text-lg font-semibold">Medicines</h2>
          <PrescriptionItemsTable items={rx.items} />
        </div>

        {rx.notes && (
          <div className="mt-5">
            <h2 className="text-sm font-semibold text-ink-2">Notes</h2>
            <p className="mt-1 whitespace-pre-wrap break-words">{rx.notes}</p>
          </div>
        )}

        <footer className="mt-10 hidden items-end justify-between gap-8 print:flex">
          <p className="text-xs text-ink-3">
            Issued by <Person person={rx.issued_by} />. The pharmacy dispenses by the prescription ID above.
          </p>
          <div className="w-56 border-t border-ink pt-1 text-center text-xs text-ink-2">{rx.doctor.full_name}</div>
        </footer>
      </article>

      {showDispensing && (
        <Section title="Dispensing" className="mt-6 print:hidden">
          {isForbidden(dispensing.error) ? (
            <p className="text-sm text-ink-3">{(dispensing.error as Error).message}</p>
          ) : dispensing.error ? (
            <ErrorNotice compact error={dispensing.error} onRetry={() => dispensing.refetch()} />
          ) : !dispensing.data ? (
            <LoadingBlock label="Loading dispensing status" className="py-6" />
          ) : (
            <div className="space-y-5">
              <DispensingTable status={dispensing.data} />
              {dispensing.data.dispensations.length > 0 && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-ink-2">Handed over</h3>
                  <Table>
                    <THead>
                      <tr>
                        <TH>When</TH>
                        <TH>By</TH>
                        <TH>Lines</TH>
                        <TH>Invoice</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {dispensing.data.dispensations.map((d) => (
                        <TR key={d.id}>
                          <TD>
                            <DateTimeText iso={d.dispensed_at} />
                          </TD>
                          <TD>
                            <Person person={d.dispensed_by} />
                          </TD>
                          <TD>
                            <ul>
                              {d.lines.map((l, i) => (
                                <li key={i}>
                                  {l.medicine.name} <span className="tabular">x {l.quantity}</span>{" "}
                                  <span className="text-ink-3">
                                    batch <Ident>{l.batch.batch_number}</Ident>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </TD>
                          <TD>
                            {can("billing:read") ? (
                              <Link href={`/billing/invoices/${d.invoice.id}`} className="text-scrub hover:underline">
                                <Ident>{d.invoice.number}</Ident>
                              </Link>
                            ) : (
                              <Ident>{d.invoice.number}</Ident>
                            )}
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              )}
            </div>
          )}
        </Section>
      )}

      {canCancel && <CancelPrescriptionDialog prescription={rx} open={cancelOpen} onOpenChange={setCancelOpen} />}
    </>
  );
}
