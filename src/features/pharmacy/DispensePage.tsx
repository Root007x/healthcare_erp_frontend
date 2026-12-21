"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "@/api/client";
import { fetchDispensingStatus, prescriptionKeys, useDispensingStatus, usePrescription } from "@/api/prescriptions";
import type { Dispensation, DispensingStatus, Prescription } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  OverriddenWarnings,
  Button,
  ButtonLink,
  TextLink,
  DateTimeText,
  DayText,
  EmptyState,
  ErrorNotice,
  Ident,
  Input,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  PatientIdentity,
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
import { config } from "@/config";
import { AllergyBanner } from "@/features/clinical/AllergyBanner";
import { routeLabel } from "@/lib/labels";
import { dispense, invalidateAfterDispense, pharmacyKeys, type DispenseLine } from "./api";
import { MedicineName, parsePrescriptionId, qty } from "./shared";
import Box from "@mui/material/Box";
import { alpha } from "@mui/material/styles";
import RefreshRounded from "@mui/icons-material/RefreshRounded";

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

  const cancelled = rx.status === "cancelled" || status.prescription_status === "cancelled";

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

      <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
        <PatientAllergies patientId={rx.patient.id} />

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

        {/* Guide 3.8: the doctor prescribed despite these; the pharmacy sees them too. */}
        <OverriddenWarnings reason={rx.override_reason} warnings={rx.overridden_warnings} />

        <DispenseForm
          // Remount with fresh defaults whenever what remains changes (after a handover or reload).
          key={status.lines.map((i) => `${i.prescription_item_id}:${i.remaining}`).join("|") + (cancelled ? ":x" : "")}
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
      </Box>
    </>
  );
}

/**
 * The patient's active allergies before anything is handed over. Reading them needs
 * `medical_history:read`, which the starter pharmacist role doesn't have (guide 2). Then
 * say so, so a missing banner isn't read as "no allergies".
 */
function PatientAllergies({ patientId }: { patientId: string }) {
  const { can } = useAuth();
  if (can("medical_history:read")) return <AllergyBanner patientId={patientId} sx={{}} />;
  return (
    <Notice tone="caution" title="Allergies aren't shown">
      Reading a patient&apos;s allergies needs the medical_history:read permission, which this account doesn&apos;t
      have.
    </Notice>
  );
}

function RxHeader({ rx }: { rx: Prescription }) {
  return (
    <PageHeader
      back={{ href: "/pharmacy/dispense", label: "Dispensing" }}
      title={`Dispense for ${rx.patient.full_name}`}
      description={<PatientIdentity patient={rx.patient} size="sm" />}
      meta={
        <>
          <span>
            Prescribed by{" "}
            <Box component="span" sx={{ color: "text.primary" }}>
              {rx.doctor.full_name}
            </Box>
          </span>
          <span>
            Issued <DateTimeText iso={rx.issued_at} />
          </span>
          {/* The id is 36 characters: let it break on a phone rather than push the page sideways. */}
          <Box
            component="span"
            sx={{ display: "inline-flex", minWidth: "0px", maxWidth: "100%", alignItems: "center", gap: 0.75 }}
          >
            Prescription{" "}
            <Ident copy sx={{ minWidth: 0 }}>
              {rx.id}
            </Ident>
          </Box>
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
          <Button
            size="sm"
            onClick={onReload}
            loading={reloading}
            icon={<RefreshRounded sx={{ fontSize: 14 }} aria-hidden />}
          >
            Reload status
          </Button>
        }
      >
        The connection dropped and the reloaded status shows no new handover. If the connection was slow, reload again
        in a moment. Dispense again only once you&apos;re sure the remaining quantities below are right.
      </Notice>
    );
  }
  return (
    <Notice
      tone="alert"
      title="We couldn't confirm the handover was recorded"
      action={
        <Button
          size="sm"
          onClick={onReload}
          loading={reloading}
          icon={<RefreshRounded sx={{ fontSize: 14 }} aria-hidden />}
        >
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
  const byItem = new Map(status.lines.map((i) => [i.prescription_item_id, i]));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(status.lines.map((i) => [i.prescription_item_id, String(i.remaining)])),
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

  const lines: DispenseLine[] = status.lines
    .map((s) => ({
      prescription_item_id: s.prescription_item_id,
      quantity: Number((values[s.prescription_item_id] ?? "").trim() || 0),
    }))
    .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);
  const invalid = status.lines.some((s) => lineError(s.prescription_item_id));
  const totalUnits = lines.reduce((sum, l) => sum + l.quantity, 0);
  const allDone = status.lines.every((s) => s.remaining === 0);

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
    setValues(Object.fromEntries(status.lines.map((i) => [i.prescription_item_id, String(fn(i.remaining))])));

  return (
    <Section
      title="Medicines"
      description={
        readOnly
          ? undefined
          : "Quantities start at what remains. Lower them for a partial handover; 0 skips a medicine."
      }
      actions={
        <Button
          size="sm"
          variant="ghost"
          onClick={onRefresh}
          loading={refreshing}
          icon={<RefreshRounded sx={{ fontSize: 14 }} aria-hidden />}
        >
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
                  <TD sx={{ minWidth: "224px" }}>
                    <MedicineName medicine={item.medicine} generic={false} />
                    <Box
                      component="p"
                      sx={{ mt: 0.25, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                    >
                      {[
                        item.dose,
                        routeLabel[item.route] ?? item.route,
                        item.frequency,
                        item.duration_days ? `for ${item.duration_days} days` : "until reviewed",
                      ].join(", ")}
                    </Box>
                    {item.instructions && (
                      <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.muted" }}>
                        {item.instructions}
                      </Box>
                    )}
                  </TD>
                  <TD align="right">{qty(s?.prescribed ?? item.quantity)}</TD>
                  <TD align="right">{s ? qty(s.dispensed) : "–"}</TD>
                  <TD align="right" sx={s && s.remaining > 0 ? { fontWeight: 500 } : undefined}>
                    {s ? s.remaining === 0 ? <StatusMark tone="scrub">Done</StatusMark> : qty(s.remaining) : "–"}
                  </TD>
                  {!readOnly && (
                    <TD align="right">
                      {s && s.remaining > 0 ? (
                        <Box sx={{ ml: "auto", width: "112px" }}>
                          <Box
                            component="label"
                            htmlFor={inputId}
                            sx={{
                              position: "absolute",
                              width: "1px",
                              height: "1px",
                              p: 0,
                              m: "-1px",
                              overflow: "hidden",
                              clip: "rect(0, 0, 0, 0)",
                              whiteSpace: "nowrap",
                              border: 0,
                            }}
                          >
                            Units of {label} to hand over now, up to {s.remaining}
                          </Box>
                          <Input
                            {...fieldAria(inputId, err)}
                            inputMode="numeric"
                            autoComplete="off"
                            value={values[item.id] ?? ""}
                            onChange={(e) => setValues((v) => ({ ...v, [item.id]: e.target.value }))}
                            disabled={busy}
                            sx={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}
                          />
                          {err && (
                            <Box
                              component="p"
                              id={`${inputId}-error`}
                              role="alert"
                              sx={{
                                mt: 0.5,
                                textAlign: "left",
                                fontSize: "0.78rem",
                                lineHeight: "1.1rem",
                                color: "error.main",
                              }}
                            >
                              {err}
                            </Box>
                          )}
                        </Box>
                      ) : (
                        <Box component="span" sx={{ color: "text.muted" }}>
                          –
                        </Box>
                      )}
                    </TD>
                  )}
                </TR>
              );
            })}
          </TBody>
        </Table>

        {rx.notes && (
          <Box component="p" sx={{ mt: 1.5, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
            <Box component="span" sx={{ fontWeight: 500, color: "text.primary" }}>
              Doctor&apos;s note:
            </Box>{" "}
            {rx.notes}
          </Box>
        )}

        {!readOnly && (
          <Box sx={{ mt: 2, "& > :not(:last-child)": { mb: 1.5 }, borderTop: 1, borderColor: "divider", pt: 2 }}>
            {error ? (
              <Box sx={{ "& > :not(:last-child)": { mb: 0.5 } }}>
                <ErrorNotice error={error} compact />
                {isApiError(error) && (error.status === 400 || error.status === 409) && (
                  <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                    Nothing was dispensed or billed. The quantities above have been reloaded.
                  </Box>
                )}
              </Box>
            ) : null}
            {allDone ? (
              <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
                Everything on this prescription has been handed over.
              </Box>
            ) : (
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1.5,
                }}
              >
                <Box
                  component="p"
                  sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}
                  aria-live="polite"
                >
                  {lines.length === 0
                    ? "Nothing selected to hand over."
                    : `${lines.length} ${lines.length === 1 ? "medicine" : "medicines"}, ${qty(totalUnits)} units. An invoice is issued for exactly this.`}
                </Box>
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                  <Button variant="ghost" onClick={() => setAll(() => 0)} disabled={busy}>
                    Clear all
                  </Button>
                  <Button variant="ghost" onClick={() => setAll((r) => r)} disabled={busy}>
                    Everything remaining
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={busy}
                    disabled={lines.length === 0 || (showErrors && invalid)}
                  >
                    Dispense
                  </Button>
                </Box>
              </Box>
            )}
          </Box>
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
  const units = result.items.reduce((s, l) => s + l.quantity, 0);
  return (
    <Box
      component="section"
      sx={{
        borderRadius: "12px",
        border: 1,
        borderColor: (t) => alpha(t.palette.primary.main, 0.4),
        bgcolor: "background.paper",
        px: { xs: 2, sm: 2.5 },
        py: 2,
      }}
      aria-labelledby="dispense-result"
    >
      <Box
        sx={{
          mb: 1.5,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 1,
        }}
      >
        <div>
          <Box
            component="h2"
            id="dispense-result"
            ref={headingRef}
            tabIndex={-1}
            sx={{
              fontSize: "1.075rem",
              lineHeight: "1.5rem",
              fontWeight: 500,
              color: "text.primary",
              "&:focus": { outline: "none" },
            }}
          >
            Dispensed {qty(units)} units
          </Box>
          <Box component="p" sx={{ mt: 0.25, fontSize: "0.875rem", lineHeight: "1.3rem", color: "text.secondary" }}>
            <DateTimeText iso={result.dispensed_at} /> by <Person person={result.dispensed_by} />
          </Box>
        </div>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Done
        </Button>
      </Box>

      <Notice
        tone="calm"
        title="Send the patient to the cashier"
        sx={{ mb: 2 }}
        action={
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            {can("billing:read") && (
              <ButtonLink size="sm" href={`/billing/invoices/${result.invoice.id}`}>
                Open invoice
              </ButtonLink>
            )}
            <ButtonLink size="sm" variant="ghost" href={`/pharmacy/handovers/${result.id}`}>
              Open the handover
            </ButtonLink>
          </Box>
        }
      >
        Invoice <Ident copy>{result.invoice.number}</Ident> for{" "}
        <MoneyText amount={result.invoice.total} currency={config.currency} strong sx={{ color: "text.primary" }} /> was
        issued for exactly what was handed over.
      </Notice>

      <HandoverLines dispensation={result} />
    </Box>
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
          {dispensation.items.map((l, i) => (
            <TR key={`${l.batch_number}-${l.prescription_item_id}-${i}`}>
              <TD>
                <MedicineName medicine={l.medicine} generic={false} />
              </TD>
              <TD>
                {/* The handover names the batch but not its id, so there is nothing to link to. */}
                <Ident>{l.batch_number}</Ident>
              </TD>
              <TD>
                <DayText day={l.expiry_date} />
              </TD>
              <TD align="right">{qty(l.quantity)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {hasSplit(dispensation) && (
        <Box component="p" sx={{ pt: 1, fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}>
          Taken from the earliest-expiring batches first, so some medicines came from more than one batch.
        </Box>
      )}
    </>
  );
}

function hasSplit(d: Dispensation) {
  const seen = new Set<string>();
  for (const l of d.items) {
    const key = l.prescription_item_id ?? l.medicine.id;
    if (seen.has(key)) return true;
    seen.add(key);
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
      <Box component="ol" sx={{ "& > :not(:last-child)": { borderBottom: 1, borderColor: "divider" } }}>
        {list.map((d) => (
          <Box component="li" key={d.id} sx={{ py: 2, "&:first-of-type": { pt: 0 }, "&:last-of-type": { pb: 0 } }}>
            <Box
              sx={{
                mb: 1,
                display: "flex",
                flexWrap: "wrap",
                alignItems: "baseline",
                justifyContent: "space-between",
                columnGap: 2,
                rowGap: 0.5,
                fontSize: "0.875rem",
                lineHeight: "1.3rem",
              }}
            >
              <p>
                <Box component="span" sx={{ fontWeight: 500 }}>
                  <DateTimeText iso={d.dispensed_at} />
                </Box>{" "}
                <Box component="span" sx={{ color: "text.secondary" }}>
                  by <Person person={d.dispensed_by} />
                </Box>
              </p>
              <Box component="p" sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                {can("billing:read") ? (
                  <Box
                    component={Link}
                    href={`/billing/invoices/${d.invoice.id}`}
                    sx={{ "&:hover": { textDecoration: "underline" } }}
                  >
                    <Ident>{d.invoice.number}</Ident>
                  </Box>
                ) : (
                  <Ident>{d.invoice.number}</Ident>
                )}
                <MoneyText amount={d.invoice.total} currency={config.currency} />
                <TextLink href={`/pharmacy/handovers/${d.id}`}>
                  {d.returns.length ? `Returns (${d.returns.length})` : "Returns"}
                </TextLink>
              </Box>
            </Box>
            <HandoverLines dispensation={d} />
          </Box>
        ))}
      </Box>
    </Section>
  );
}
