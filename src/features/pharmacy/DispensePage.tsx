"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { isApiError } from "@/api/client";
import { fetchDispensingStatus, prescriptionKeys, useDispensingStatus, usePrescription } from "@/api/prescriptions";
import type { Dispensation, DispensingStatus, Prescription } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ButtonLink,
  DateTimeText,
  DayText,
  EmptyState,
  ErrorNotice,
  Ident,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  Person,
  Section,
  StatusMark,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  fieldAria,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import { routeLabel } from "@/lib/labels";
import { dispense, invalidateAfterDispense, pharmacyKeys, type DispenseLine } from "./api";
import { MedicineName, parsePrescriptionId, qty } from "./shared";

const MAX_LINES = 30;
const MAX_QTY = 100_000;

export function DispensePage() {
  return (
    <Guard all={["pharmacy:dispense", "pharmacy:read", "prescriptions:read"]}>
      <Dispense />
    </Guard>
  );
}

type Unconfirmed = "checking" | "recorded" | "not-recorded" | "failed";

function Dispense() {
  const params = useParams<{ prescriptionId: string }>();
  const id = parsePrescriptionId(params.prescriptionId ?? "");
  const qc = useQueryClient();
  const rxQuery = usePrescription(id ?? undefined);
  const statusQuery = useDispensingStatus(id ?? undefined);
  const [result, setResult] = useState<Dispensation | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<Unconfirmed | null>(null);
  // Kept here, not in the form: the form remounts when a reload changes what remains.
  const [formError, setFormError] = useState<unknown>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  if (!id) {
    return (
      <EmptyState
        title="That isn't a prescription id"
        action={<ButtonLink href="/pharmacy/dispense">Find a prescription</ButtonLink>}
      >
        Check the id printed on the prescription and try again.
      </EmptyState>
    );
  }

  const error = rxQuery.error ?? (statusQuery.data ? null : statusQuery.error);
  if (error) {
    return (
      <>
        <PageHeader title="Dispense" back={{ href: "/pharmacy/dispense", label: "Dispensing" }} />
        <ErrorNotice
          error={error}
          onRetry={() => {
            void rxQuery.refetch();
            void statusQuery.refetch();
          }}
        />
      </>
    );
  }
  const rx = rxQuery.data;
  const status = statusQuery.data;
  if (!rx || !status) return <LoadingBlock label="Opening the prescription" />;

  const cancelled = rx.status === "cancelled" || status.status === "cancelled";

  /** The handover may or may not have happened: reload what's recorded, never resend (guide 9.3). */
  const checkAfterNetworkError = async (known: Set<string>) => {
    setUnconfirmed("checking");
    setResult(null);
    setFormError(null);
    try {
      const fresh = await qc.fetchQuery({
        queryKey: prescriptionKeys.dispensing(id),
        queryFn: ({ signal }) => fetchDispensingStatus(id, signal),
        staleTime: 0,
      });
      const added = (fresh.dispensations ?? [])
        .filter((d) => !known.has(d.id))
        .sort((a, b) => b.dispensed_at.localeCompare(a.dispensed_at));
      if (added.length > 0) {
        setResult(added[0]);
        setUnconfirmed("recorded");
      } else {
        setUnconfirmed("not-recorded");
      }
    } catch {
      setUnconfirmed("failed");
    } finally {
      invalidateAfterDispense(qc, { id, patientId: rx.patient.id });
    }
  };

  return (
    <>
      <RxHeader rx={rx} />

      <div className="space-y-5">
        {unconfirmed && (
          <UnconfirmedNotice
            state={unconfirmed}
            onReload={() => void statusQuery.refetch()}
            reloading={statusQuery.isFetching}
            onDismiss={() => setUnconfirmed(null)}
          />
        )}

        {result && <DispenseResult result={result} headingRef={resultRef} onDone={() => setResult(null)} />}

        {cancelled && (
          <Notice tone="alert" title="This prescription was cancelled">
            {rx.cancellation ? (
              <>
                {rx.cancellation.reason} (cancelled by <Person person={rx.cancellation.cancelled_by} />,{" "}
                <DateTimeText iso={rx.cancellation.cancelled_at} />
                ).{" "}
              </>
            ) : null}
            Nothing more can be dispensed from it. Anything handed over earlier stays dispensed and billed.
          </Notice>
        )}

        <DispenseForm
          // Remount with fresh defaults whenever what remains changes (after a handover or reload).
          key={status.items.map((i) => `${i.prescription_item_id}:${i.remaining}`).join("|") + (cancelled ? ":x" : "")}
          prescriptionId={id}
          rx={rx}
          status={status}
          readOnly={cancelled}
          refreshing={statusQuery.isFetching}
          onRefresh={() => void statusQuery.refetch()}
          error={formError}
          onError={setFormError}
          onDispensed={(d) => {
            setUnconfirmed(null);
            setResult(d);
          }}
          onNetworkError={(known) => void checkAfterNetworkError(known)}
        />

        <EarlierHandovers status={status} excludeId={result?.id} />
      </div>
    </>
  );
}

function RxHeader({ rx }: { rx: Prescription }) {
  return (
    <PageHeader
      back={{ href: "/pharmacy/dispense", label: "Dispensing" }}
      title={
        <span>
          Dispense for {rx.patient.full_name}{" "}
          <Ident className="ml-1 text-lg font-normal text-ink-2">{rx.patient.patient_number}</Ident>
        </span>
      }
      meta={
        <>
          <span>
            Prescribed by <span className="text-ink">{rx.doctor.full_name}</span>
          </span>
          <span>
            Issued <DateTimeText iso={rx.issued_at} />
          </span>
          <span className="inline-flex items-center gap-1.5">
            Prescription <Ident copy>{rx.id}</Ident>
          </span>
          {rx.status === "cancelled" ? (
            <StatusMark tone="muted">Cancelled</StatusMark>
          ) : (
            <StatusMark tone="scrub">Active</StatusMark>
          )}
        </>
      }
    />
  );
}

function UnconfirmedNotice({
  state,
  onReload,
  reloading,
  onDismiss,
}: {
  state: Unconfirmed;
  onReload: () => void;
  reloading: boolean;
  onDismiss: () => void;
}) {
  if (state === "checking") {
    return (
      <Notice tone="caution" title="We couldn't confirm the handover was recorded">
        Reloading what&apos;s been dispensed on this prescription. Don&apos;t dispense again yet.
      </Notice>
    );
  }
  if (state === "recorded") {
    return (
      <Notice
        tone="calm"
        title="The handover was recorded"
        action={
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        }
      >
        The connection dropped, but the reloaded status shows it was saved and billed. Don&apos;t dispense it again.
      </Notice>
    );
  }
  if (state === "not-recorded") {
    return (
      <Notice
        tone="caution"
        title="Nothing new is recorded yet"
        action={
          <Button size="sm" onClick={onReload} loading={reloading} icon={<RotateCw className="size-3.5" aria-hidden />}>
            Reload status
          </Button>
        }
      >
        The connection dropped and the reloaded status shows no new handover. If the connection was slow, reload again in a
        moment. Dispense again only once you&apos;re sure the remaining quantities below are right.
      </Notice>
    );
  }
  return (
    <Notice
      tone="alert"
      title="We couldn't confirm the handover was recorded"
      action={
        <Button size="sm" onClick={onReload} loading={reloading} icon={<RotateCw className="size-3.5" aria-hidden />}>
          Reload status
        </Button>
      }
    >
      The status couldn&apos;t be reloaded either. Check the connection and reload it before dispensing again: the first
      attempt may have been saved and billed.
    </Notice>
  );
}

/* ------------------------------------------------------------------- form */

function DispenseForm({
  prescriptionId,
  rx,
  status,
  readOnly,
  refreshing,
  onRefresh,
  error,
  onError: setError,
  onDispensed,
  onNetworkError,
}: {
  error: unknown;
  onError: (e: unknown) => void;
  prescriptionId: string;
  rx: Prescription;
  status: DispensingStatus;
  readOnly: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onDispensed: (d: Dispensation) => void;
  onNetworkError: (known: Set<string>) => void;
}) {
  const qc = useQueryClient();
  const byItem = new Map(status.items.map((i) => [i.prescription_item_id, i]));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(status.items.map((i) => [i.prescription_item_id, String(i.remaining)])),
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [showErrors, setShowErrors] = useState(false);

  const lineError = (itemId: string): string | undefined => {
    const s = byItem.get(itemId);
    if (!s) return undefined;
    const raw = (values[itemId] ?? "").trim();
    if (raw === "") return undefined;
    if (!/^\d{1,6}$/.test(raw)) return "Enter a whole number.";
    const n = Number(raw);
    if (n > s.remaining) return `Only ${qty(s.remaining)} remain to be dispensed.`;
    if (n > MAX_QTY) return `At most ${qty(MAX_QTY)} at a time.`;
    return undefined;
  };

  const lines: DispenseLine[] = status.items
    .map((s) => ({ prescription_item_id: s.prescription_item_id, quantity: Number((values[s.prescription_item_id] ?? "").trim() || 0) }))
    .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);
  const invalid = status.items.some((s) => lineError(s.prescription_item_id));
  const totalUnits = lines.reduce((sum, l) => sum + l.quantity, 0);
  const allDone = status.items.every((s) => s.remaining === 0);

  const submit = async () => {
    if (busyRef.current || readOnly) return;
    setShowErrors(true);
    if (invalid || lines.length === 0) return;
    if (lines.length > MAX_LINES) {
      setError(new Error(`Dispense at most ${MAX_LINES} lines at a time.`));
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const known = new Set((status.dispensations ?? []).map((d) => d.id));
    try {
      const result = await dispense(prescriptionId, lines);
      setError(null);
      invalidateAfterDispense(qc, { id: prescriptionId, patientId: rx.patient.id });
      onDispensed(result);
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        onNetworkError(known);
        return;
      }
      // 400 (cancelled, no price, too many) and 409 (stock): nothing was dispensed or billed.
      setError(err);
      if (isApiError(err) && (err.status === 409 || err.status === 400)) {
        void qc.invalidateQueries({ queryKey: prescriptionKeys.dispensing(prescriptionId) });
        void qc.invalidateQueries({ queryKey: pharmacyKeys.stock() });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const setAll = (fn: (remaining: number) => number) =>
    setValues(Object.fromEntries(status.items.map((i) => [i.prescription_item_id, String(fn(i.remaining))])));

  return (
    <Section
      title="Medicines"
      description={
        readOnly
          ? undefined
          : "Quantities start at what remains. Lower them for a partial handover; 0 skips a medicine."
      }
      actions={
        <Button size="sm" variant="ghost" onClick={onRefresh} loading={refreshing} icon={<RotateCw className="size-3.5" aria-hidden />}>
          Reload status
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        noValidate
      >
        <Table>
          <THead>
            <tr>
              <TH>Medicine</TH>
              <TH align="right">Prescribed</TH>
              <TH align="right">Dispensed</TH>
              <TH align="right">Remaining</TH>
              {!readOnly && <TH align="right">Hand over now</TH>}
            </tr>
          </THead>
          <TBody>
            {rx.items.map((item) => {
              const s = byItem.get(item.id);
              const inputId = `qty-${item.id}`;
              const err = showErrors || values[item.id] !== String(s?.remaining) ? lineError(item.id) : undefined;
              const label = `${item.medicine.name}${item.medicine.strength ? ` ${item.medicine.strength}` : ""}`;
              return (
                <TR key={item.id} muted={!!s && s.remaining === 0}>
                  <TD>
                    <MedicineName medicine={item.medicine} generic={false} />
                    <p className="mt-0.5 text-sm text-ink-2">
                      {[
                        item.dose,
                        routeLabel[item.route] ?? item.route,
                        item.frequency,
                        item.duration_days ? `for ${item.duration_days} days` : "until reviewed",
                      ].join(", ")}
                    </p>
                    {item.instructions && <p className="text-sm text-ink-3">{item.instructions}</p>}
                  </TD>
                  <TD align="right">{qty(s?.prescribed ?? item.quantity)}</TD>
                  <TD align="right">{s ? qty(s.dispensed) : "–"}</TD>
                  <TD align="right" className={cn(s && s.remaining > 0 && "font-semibold")}>
                    {s ? (s.remaining === 0 ? <StatusMark tone="scrub">Done</StatusMark> : qty(s.remaining)) : "–"}
                  </TD>
                  {!readOnly && (
                    <TD align="right">
                      {s && s.remaining > 0 ? (
                        <div className="ml-auto w-28">
                          <label htmlFor={inputId} className="sr-only">
                            Units of {label} to hand over now, up to {s.remaining}
                          </label>
                          <input
                            {...fieldAria(inputId, err)}
                            inputMode="numeric"
                            autoComplete="off"
                            value={values[item.id] ?? ""}
                            onChange={(e) => setValues((v) => ({ ...v, [item.id]: e.target.value }))}
                            disabled={busy}
                            className={cn(
                              "h-10 w-full rounded-md border border-rule-strong bg-surface px-3 text-right tabular text-[0.95rem]",
                              "hover:border-ink-3 focus:border-scrub focus:outline-none focus:ring-2 focus:ring-scrub/20",
                              "aria-[invalid=true]:border-alert disabled:bg-paper disabled:text-ink-3",
                            )}
                          />
                          {err && (
                            <p id={`${inputId}-error`} role="alert" className="mt-1 text-left text-xs text-alert">
                              {err}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-ink-3">–</span>
                      )}
                    </TD>
                  )}
                </TR>
              );
            })}
          </TBody>
        </Table>

        {rx.notes && (
          <p className="mt-3 text-sm text-ink-2">
            <span className="font-semibold text-ink">Doctor&apos;s note:</span> {rx.notes}
          </p>
        )}

        {!readOnly && (
          <div className="mt-4 space-y-3 border-t border-rule pt-4">
            {error ? (
              <div className="space-y-1">
                <ErrorNotice error={error} compact />
                {isApiError(error) && (error.status === 400 || error.status === 409) && (
                  <p className="text-sm text-ink-2">Nothing was dispensed or billed. The quantities above have been reloaded.</p>
                )}
              </div>
            ) : null}
            {allDone ? (
              <p className="text-sm text-ink-2">Everything on this prescription has been handed over.</p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-2" aria-live="polite">
                  {lines.length === 0
                    ? "Nothing selected to hand over."
                    : `${lines.length} ${lines.length === 1 ? "medicine" : "medicines"}, ${qty(totalUnits)} units. An invoice is issued for exactly this.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" onClick={() => setAll(() => 0)} disabled={busy}>
                    Clear all
                  </Button>
                  <Button variant="ghost" onClick={() => setAll((r) => r)} disabled={busy}>
                    Everything remaining
                  </Button>
                  <Button type="submit" variant="primary" loading={busy} disabled={lines.length === 0 || (showErrors && invalid)}>
                    Dispense
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </form>
    </Section>
  );
}

/* ----------------------------------------------------------------- result */

function DispenseResult({
  result,
  headingRef,
  onDone,
}: {
  result: Dispensation;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onDone: () => void;
}) {
  const { can } = useAuth();
  const units = result.lines.reduce((s, l) => s + l.quantity, 0);
  return (
    <section className="rounded-lg border border-scrub/40 bg-surface px-4 py-4 sm:px-5" aria-labelledby="dispense-result">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="dispense-result" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink focus:outline-none">
            Dispensed {qty(units)} units
          </h2>
          <p className="mt-0.5 text-sm text-ink-2">
            <DateTimeText iso={result.dispensed_at} /> by <Person person={result.dispensed_by} />
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>

      <Notice
        tone="calm"
        title="Send the patient to the cashier"
        className="mb-4"
        action={
          can("billing:read") ? (
            <ButtonLink size="sm" href={`/billing/invoices/${result.invoice.id}`}>
              Open invoice
            </ButtonLink>
          ) : undefined
        }
      >
        Invoice <Ident copy>{result.invoice.number}</Ident> for{" "}
        <MoneyText amount={result.invoice.total} currency={result.invoice.currency} strong className="text-ink" /> was
        issued for exactly what was handed over.
      </Notice>

      <HandoverLines dispensation={result} />
    </section>
  );
}

function HandoverLines({ dispensation }: { dispensation: Dispensation }) {
  return (
    <>
      <Table>
        <THead>
          <tr>
            <TH>Medicine</TH>
            <TH>Batch</TH>
            <TH>Expiry date</TH>
            <TH align="right">Units</TH>
          </tr>
        </THead>
        <TBody>
          {dispensation.lines.map((l, i) => (
            <TR key={`${l.batch.id}-${l.prescription_item_id}-${i}`}>
              <TD>
                <MedicineName medicine={l.medicine} generic={false} />
              </TD>
              <TD>
                <Link href={`/pharmacy/batches/${l.batch.id}`} className="hover:underline">
                  <Ident>{l.batch.batch_number}</Ident>
                </Link>
              </TD>
              <TD>
                <DayText day={l.batch.expiry_date} />
              </TD>
              <TD align="right">{qty(l.quantity)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {hasSplit(dispensation) && (
        <p className="pt-2 text-xs text-ink-3">
          Taken from the earliest-expiring batches first, so some medicines came from more than one batch.
        </p>
      )}
    </>
  );
}

function hasSplit(d: Dispensation) {
  const seen = new Set<string>();
  for (const l of d.lines) {
    if (seen.has(l.prescription_item_id)) return true;
    seen.add(l.prescription_item_id);
  }
  return false;
}

/* -------------------------------------------------------------- earlier */

function EarlierHandovers({ status, excludeId }: { status: DispensingStatus; excludeId?: string }) {
  const { can } = useAuth();
  const list = (status.dispensations ?? [])
    .filter((d) => d.id !== excludeId)
    .sort((a, b) => b.dispensed_at.localeCompare(a.dispensed_at));
  if (list.length === 0) return null;
  return (
    <Section title="Earlier handovers" description="Newest first. Each one was billed on its own invoice.">
      <ol className="divide-y divide-rule">
        {list.map((d) => (
          <li key={d.id} className="py-4 first:pt-0 last:pb-0">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <p>
                <span className="font-semibold">
                  <DateTimeText iso={d.dispensed_at} />
                </span>{" "}
                <span className="text-ink-2">
                  by <Person person={d.dispensed_by} />
                </span>
              </p>
              <p className="flex items-center gap-2">
                {can("billing:read") ? (
                  <Link href={`/billing/invoices/${d.invoice.id}`} className="hover:underline">
                    <Ident>{d.invoice.number}</Ident>
                  </Link>
                ) : (
                  <Ident>{d.invoice.number}</Ident>
                )}
                <MoneyText amount={d.invoice.total} currency={d.invoice.currency} />
              </p>
            </div>
            <HandoverLines dispensation={d} />
          </li>
        ))}
      </ol>
    </Section>
  );
}
