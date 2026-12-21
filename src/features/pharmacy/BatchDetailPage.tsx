"use client";

import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "@/api/client";
import type { Batch, MovementKind, StockMovement } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  DateInput,
  DateTimeText,
  DayText,
  Dialog,
  EmptyState,
  ErrorNotice,
  Field,
  FormError,
  Ident,
  Input,
  KeyValues,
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
  Textarea,
  TextLink,
  TH,
  THead,
  TR,
  WithReason,
  fieldAria,
  type Tone,
} from "@/components/ui";
import { applyServerErrors } from "@/lib/forms";
import { useHospitalToday } from "@/lib/hooks";
import { movementKindLabel } from "@/lib/labels";
import { invalidateStock, pharmacyKeys, useBatch, useMovements } from "./api";
import { ExpiryMark, MedicineName, qty, signedQty } from "./shared";
import Box from "@mui/material/Box";

export function BatchDetailPage() {
  return (
    <Guard all={["pharmacy:read"]}>
      <BatchDetail />
    </Guard>
  );
}

type AdjustKind = "adjustment" | "write_off";
type Unconfirmed = { state: "checking" | "checked" | "failed"; summary: string };

const kindTone: Record<MovementKind, Tone> = {
  received: "scrub",
  dispensed: "calm",
  returned: "scrub",
  adjustment: "neutral",
  write_off: "alert",
  supplier_return: "muted",
};

function BatchDetail() {
  const { batchId } = useParams<{ batchId: string }>();
  const qc = useQueryClient();
  const { can } = useAuth();
  const today = useHospitalToday();
  const batchQuery = useBatch(batchId);
  const movementsQuery = useMovements(batchId);
  const [dialog, setDialog] = useState<AdjustKind | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<Unconfirmed | null>(null);

  const batch = batchQuery.data;

  /** The adjustment may or may not have been recorded: reload the ledger first (guide 9.3). */
  const checkAfterNetworkError = async (summary: string) => {
    setUnconfirmed({ state: "checking", summary });
    invalidateStock(qc);
    try {
      await Promise.all([
        qc.refetchQueries({ queryKey: pharmacyKeys.movements(batchId), type: "all" }),
        qc.refetchQueries({ queryKey: pharmacyKeys.batch(batchId), type: "all" }),
      ]);
      const failed =
        qc.getQueryState(pharmacyKeys.movements(batchId))?.status === "error" ||
        qc.getQueryState(pharmacyKeys.batch(batchId))?.status === "error";
      setUnconfirmed({ state: failed ? "failed" : "checked", summary });
    } catch {
      setUnconfirmed({ state: "failed", summary });
    }
  };

  if (batchQuery.error) return <ErrorNotice error={batchQuery.error} onRetry={() => batchQuery.refetch()} />;
  if (!batch) return <LoadingBlock label="Opening the batch" />;

  const empty = batch.quantity_on_hand === 0;

  return (
    <>
      <PageHeader
        back={{ href: `/pharmacy/medicines/${batch.medicine.id}`, label: "Back to the medicine" }}
        title={
          <Box component="span" sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5 }}>
            <span>Batch</span>
            <Ident copy>{batch.batch_number}</Ident>
          </Box>
        }
        description={
          <TextLink href={`/pharmacy/medicines/${batch.medicine.id}`}>
            <MedicineName medicine={batch.medicine} />
          </TextLink>
        }
        actions={
          can("pharmacy:manage") && (
            <>
              <Button onClick={() => setCorrecting(true)}>Correct expiry date</Button>
              <Button onClick={() => setDialog("adjustment")}>Record adjustment</Button>
              <WithReason reason={empty ? "This batch has no units on hand to write off." : null}>
                <Button variant="quiet-danger" onClick={() => setDialog("write_off")} disabled={empty}>
                  Write off stock
                </Button>
              </WithReason>
            </>
          )
        }
      />

      <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
        {unconfirmed && <UnconfirmedNotice u={unconfirmed} onDismiss={() => setUnconfirmed(null)} />}

        <Section title="Batch">
          <KeyValues
            columns={3}
            items={[
              {
                label: "On hand",
                value: (
                  <Box
                    component="span"
                    sx={{
                      fontVariantNumeric: "tabular-nums",
                      fontSize: "1.075rem",
                      lineHeight: "1.5rem",
                      fontWeight: 500,
                    }}
                  >
                    {qty(batch.quantity_on_hand)} units
                  </Box>
                ),
              },
              {
                label: "Received",
                value: (
                  <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {qty(batch.quantity_received)} units
                  </Box>
                ),
              },
              {
                label: "Expiry date",
                value: (
                  <Box
                    component="span"
                    sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 0.5 }}
                  >
                    <DayText day={batch.expiry_date} long />
                    <ExpiryMark expiryDate={batch.expiry_date} today={today} />
                  </Box>
                ),
              },
              { label: "Unit cost", value: batch.unit_cost === null ? null : <MoneyText amount={batch.unit_cost} /> },
              { label: "Supplier", value: batch.supplier },
              { label: "Received on", value: <DateTimeText iso={batch.received_at} /> },
            ]}
          />
          {batch.expiry_corrections.length > 0 && (
            <Box sx={{ mt: 2, pt: 1.5, borderTop: 1, borderColor: "divider" }}>
              <Box component="h3" sx={{ m: 0, mb: 0.5, typography: "subtitle2" }}>
                Expiry date corrected
              </Box>
              <Box component="ul" sx={{ m: 0, pl: 2.5, typography: "body2" }}>
                {batch.expiry_corrections.map((c, i) => (
                  <li key={i}>
                    <DayText day={c.from_date} /> to <DayText day={c.to_date} /> on <DateTimeText iso={c.corrected_at} />{" "}
                    by <Person person={c.corrected_by} />: {c.reason}
                  </li>
                ))}
              </Box>
            </Box>
          )}
        </Section>

        <Ledger
          movements={movementsQuery.data}
          error={movementsQuery.error}
          isFetching={movementsQuery.isFetching}
          onRetry={() => movementsQuery.refetch()}
        />
      </Box>

      {can("pharmacy:manage") && correcting && <ExpiryDialog batch={batch} onClose={() => setCorrecting(false)} />}

      {can("pharmacy:manage") && dialog && (
        <AdjustDialog
          batch={batch}
          initialKind={dialog}
          onClose={() => setDialog(null)}
          onNetworkError={(summary) => {
            setDialog(null);
            void checkAfterNetworkError(summary);
          }}
        />
      )}
    </>
  );
}

function UnconfirmedNotice({ u, onDismiss }: { u: Unconfirmed; onDismiss: () => void }) {
  const dismiss = (
    <Button size="sm" variant="ghost" onClick={onDismiss}>
      Dismiss
    </Button>
  );
  if (u.state === "checking") {
    return (
      <Notice tone="caution" title="We couldn't confirm the change was recorded">
        Reloading the ledger to check. Don&apos;t record it again yet.
      </Notice>
    );
  }
  if (u.state === "failed") {
    return (
      <Notice tone="alert" title="We couldn't confirm the change was recorded" action={dismiss}>
        The ledger couldn&apos;t be reloaded either. Check the connection and reload the page, then look for “
        {u.summary}” in the ledger before recording it again.
      </Notice>
    );
  }
  return (
    <Notice tone="caution" title="Check the ledger before trying again" action={dismiss}>
      We couldn&apos;t confirm “{u.summary}” was recorded. The ledger below has been reloaded: if it&apos;s there, it
      was saved. Record it again only if it&apos;s missing.
    </Notice>
  );
}

/* ----------------------------------------------------------------- ledger */

function Ledger({
  movements,
  error,
  isFetching,
  onRetry,
}: {
  movements: StockMovement[] | undefined;
  error: unknown;
  isFetching: boolean;
  onRetry: () => void;
}) {
  const rows = useMemo(
    () =>
      movements
        ? movements
            .map((m, i) => ({ m, i }))
            .sort((a, b) => a.m.recorded_at.localeCompare(b.m.recorded_at) || a.i - b.i)
            .map(({ m }) => m)
        : [],
    [movements],
  );

  return (
    <Section title="Ledger" description="Every change to this batch, oldest first. The balance never goes below zero.">
      {error ? (
        <ErrorNotice error={error} onRetry={onRetry} />
      ) : !movements ? (
        <LoadingBlock label="Loading the ledger" />
      ) : rows.length === 0 ? (
        <EmptyState title="No movements recorded" />
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Movement</TH>
                <TH align="right">Quantity</TH>
                <TH align="right">Balance after</TH>
                <TH>Reason</TH>
                <TH>By</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((m) => (
                <TR key={m.id}>
                  <TD>
                    <DateTimeText iso={m.recorded_at} />
                  </TD>
                  <TD>
                    <StatusMark tone={kindTone[m.kind]}>{movementKindLabel[m.kind] ?? m.kind}</StatusMark>
                    {m.reference && (
                      <Ident
                        sx={{
                          mt: 0.25,
                          display: "block",
                          fontSize: "0.78rem",
                          lineHeight: "1.1rem",
                          color: "text.muted",
                        }}
                      >
                        {m.reference}
                      </Ident>
                    )}
                  </TD>
                  <TD align="right" sx={{ fontWeight: 500, color: m.quantity < 0 ? "error.main" : "primary.main" }}>
                    {signedQty(m.quantity)}
                  </TD>
                  <TD align="right">{qty(m.balance_after)}</TD>
                  <TD sx={{ maxWidth: "40ch", color: "text.secondary" }}>
                    {m.reason ?? (
                      <Box component="span" sx={{ color: "text.muted" }}>
                        –
                      </Box>
                    )}
                  </TD>
                  <TD>
                    <Person person={m.recorded_by} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Box>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------- adjustment */

const adjustSchema = z.object({
  kind: z.enum(["adjustment", "write_off"]),
  direction: z.enum(["add", "remove"]),
  quantity: z
    .string()
    .trim()
    .refine(
      (v) => /^\d{1,7}$/.test(v) && Number(v) >= 1 && Number(v) <= 1_000_000,
      "A whole number of units from 1 to 1,000,000.",
    )
    .transform((v) => Number(v)),
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters.").max(500, "Keep it under 500 characters."),
});

type AdjustInput = z.input<typeof adjustSchema>;
type AdjustOutput = z.output<typeof adjustSchema>;

function AdjustDialog({
  batch,
  initialKind,
  onClose,
  onNetworkError,
}: {
  batch: Batch;
  initialKind: AdjustKind;
  onClose: () => void;
  onNetworkError: (summary: string) => void;
}) {
  const qc = useQueryClient();
  const [topError, setTopError] = useState<unknown>(null);

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<AdjustInput, unknown, AdjustOutput>({
    resolver: zodResolver(adjustSchema),
    defaultValues: { kind: initialKind, direction: "remove", quantity: "", reason: "" },
  });

  const kind = useWatch({ control, name: "kind" });
  const direction = useWatch({ control, name: "direction" });
  const rawQty = useWatch({ control, name: "quantity" });
  const removing = kind === "write_off" || direction === "remove";
  const n = /^\d{1,7}$/.test(rawQty.trim()) ? Number(rawQty.trim()) : null;
  const after = n === null ? null : batch.quantity_on_hand + (removing ? -n : n);

  const onSubmit = async (v: AdjustOutput) => {
    setTopError(null);
    const isRemoval = v.kind === "write_off" || v.direction === "remove";
    if (isRemoval && v.quantity > batch.quantity_on_hand) {
      setError("quantity", {
        type: "manual",
        message: `Only ${qty(batch.quantity_on_hand)} units are on hand. Stock can't go below zero.`,
      });
      return;
    }
    const signed = isRemoval ? -v.quantity : v.quantity;
    const summary = `${v.kind === "write_off" ? "Write off" : "Adjustment"} ${signedQty(signed)}: ${v.reason}`;
    try {
      await api.post<StockMovement>(`/batches/${batch.id}/adjustments`, {
        kind: v.kind,
        quantity: signed,
        reason: v.reason,
      });
      invalidateStock(qc);
      toast.success(
        v.kind === "write_off" ? `Wrote off ${qty(v.quantity)} units` : `Adjustment of ${signedQty(signed)} recorded`,
      );
      onClose();
    } catch (err) {
      if (isApiError(err) && err.networkError) {
        // Never resend a stock write blind: it would adjust twice (guide 9.3).
        onNetworkError(summary);
        return;
      }
      if (isApiError(err) && err.status === 409) {
        // Stock moved under us (dispensing, another adjustment): show the server's sentence and reload.
        invalidateStock(qc);
        setTopError(err);
        return;
      }
      if (!isApiError(err) || err.status !== 422) {
        setTopError(err);
        return;
      }
      const msg = applyServerErrors(err, setError, ["kind", "quantity", "reason"]);
      setTopError(msg ? new Error(msg) : null);
    }
  };

  const title = kind === "write_off" ? "Write off stock" : "Record adjustment";

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={`Batch ${batch.batch_number}, ${qty(batch.quantity_on_hand)} units on hand.`}
      dismissable={!isSubmitting}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Go back
          </Button>
          <Button type="submit" form="adjust-form" variant={kind === "write_off" ? "danger" : "primary"} loading={isSubmitting}>
            {title}
          </Button>
        </>
      }
    >
      <Box
        component="form"
        id="adjust-form"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        sx={{ "& > :not(:last-child)": { mb: 2 } }}
      >
        <FormError error={topError} />

        <fieldset>
          <Box
            component="legend"
            sx={{ mb: 0.75, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
          >
            What happened
          </Box>
          <Box sx={{ "& > :not(:last-child)": { mb: 1 } }}>
            <Box
              component="label"
              sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, fontSize: "0.875rem", lineHeight: "1.3rem" }}
            >
              <Box
                component="input"
                type="radio"
                value="adjustment"
                sx={{ mt: 0.25, width: "16px", height: "16px", accentColor: "var(--mui-palette-primary-main)" }}
                {...register("kind")}
              />
              <span>
                <Box component="span" sx={{ color: "text.primary" }}>
                  The count differs from the record
                </Box>
                <Box
                  component="span"
                  sx={{ display: "block", fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                >
                  A stock count correction, up or down.
                </Box>
              </span>
            </Box>
            <Box
              component="label"
              sx={{ display: "flex", alignItems: "flex-start", gap: 1.25, fontSize: "0.875rem", lineHeight: "1.3rem" }}
            >
              <Box
                component="input"
                type="radio"
                value="write_off"
                sx={{ mt: 0.25, width: "16px", height: "16px", accentColor: "var(--mui-palette-primary-main)" }}
                {...register("kind")}
              />
              <span>
                <Box component="span" sx={{ color: "text.primary" }}>
                  Units are expired, damaged or lost
                </Box>
                <Box
                  component="span"
                  sx={{ display: "block", fontSize: "0.78rem", lineHeight: "1.1rem", color: "text.muted" }}
                >
                  A write-off always removes units.
                </Box>
              </span>
            </Box>
          </Box>
        </fieldset>

        {kind === "adjustment" && (
          <fieldset>
            <Box
              component="legend"
              sx={{ mb: 0.75, fontSize: "0.875rem", lineHeight: "1.3rem", fontWeight: 500, color: "text.primary" }}
            >
              Direction
            </Box>
            <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 3, rowGap: 1 }}>
              <Box
                component="label"
                sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: "0.875rem", lineHeight: "1.3rem" }}
              >
                <Box
                  component="input"
                  type="radio"
                  value="remove"
                  sx={{ width: "16px", height: "16px", accentColor: "var(--mui-palette-primary-main)" }}
                  {...register("direction")}
                />
                Fewer on the shelf: remove units
              </Box>
              <Box
                component="label"
                sx={{ display: "flex", alignItems: "center", gap: 1, fontSize: "0.875rem", lineHeight: "1.3rem" }}
              >
                <Box
                  component="input"
                  type="radio"
                  value="add"
                  sx={{ width: "16px", height: "16px", accentColor: "var(--mui-palette-primary-main)" }}
                  {...register("direction")}
                />
                More on the shelf: add units
              </Box>
            </Box>
          </fieldset>
        )}

        <Field
          label={removing ? "Units to remove" : "Units to add"}
          htmlFor="adj-qty"
          error={errors.quantity?.message}
          hint={
            after === null
              ? "Enter a whole number of units."
              : after < 0
                ? undefined
                : `On hand after this: ${qty(after)} units.`
          }
          required
          sx={{ maxWidth: "320px" }}
        >
          <Input
            {...fieldAria("adj-qty", errors.quantity?.message, true)}
            inputMode="numeric"
            sx={{ fontVariantNumeric: "tabular-nums" }}
            autoFocus
            {...register("quantity")}
          />
        </Field>
        {after !== null && after < 0 && !errors.quantity && (
          <Box component="p" sx={{ fontSize: "0.875rem", lineHeight: "1.3rem", color: "error.main" }} role="alert">
            Only {qty(batch.quantity_on_hand)} units are on hand. Stock can&apos;t go below zero.
          </Box>
        )}

        <Field
          label="Reason"
          htmlFor="adj-reason"
          error={errors.reason?.message}
          hint="3 to 500 characters. It stays in the ledger."
          required
        >
          <Textarea
            {...fieldAria("adj-reason", errors.reason?.message, true)}
            rows={3}
            maxLength={500}
            {...register("reason")}
          />
        </Field>
      </Box>
    </Dialog>
  );
}

/* ------------------------------------------------------ expiry correction */

/**
 * Guide 3.10: an expiry date typed wrongly when the batch arrived (`pharmacy:manage`). It
 * counts at once: a past date makes the units expired stock, a later one can make expired
 * units usable again. The earlier date and the reason stay on the batch.
 */
function ExpiryDialog({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const qc = useQueryClient();
  const today = useHospitalToday();
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{ day?: string; reason?: string }>({});
  const [top, setTop] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const wasExpired = batch.expiry_date <= today;
  const willExpire = !!day && day <= today;

  const submit = async () => {
    const p: typeof problems = {};
    if (!day) p.day = "Enter the date printed on the pack.";
    else if (day === batch.expiry_date) p.day = "That's the date it already has.";
    const r = reason.trim();
    if (r.length < 3) p.reason = "Give a reason of at least 3 characters.";
    else if (r.length > 500) p.reason = "Keep it under 500 characters.";
    setProblems(p);
    if (p.day || p.reason) return;
    setBusy(true);
    setTop(null);
    try {
      await api.post<Batch>(`/batches/${batch.id}/expiry-corrections`, { expiry_date: day, reason: r });
      toast.success("Expiry date corrected");
      onClose();
    } catch (e) {
      // The same date twice is refused, so a lost answer is safe to check by reloading.
      setTop(e);
    } finally {
      invalidateStock(qc);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Correct the expiry date"
      description={
        <>
          For a date typed wrongly when the batch arrived. It now says <DayText day={batch.expiry_date} long />.
        </>
      }
      size="sm"
      dismissable={!busy}
      confirmDiscard={!!day || reason.trim() !== ""}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Correct it
          </Button>
        </>
      }
    >
      <Box sx={{ "& > :not(:last-child)": { mb: 2 } }}>
        <FormError error={top} />
        <Field label="Expiry date on the pack" htmlFor="expiry-day" error={problems.day} required>
          <DateInput
            {...fieldAria("expiry-day", problems.day, true)}
            min="2000-01-01"
            max="2999-12-31"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            sx={{ maxWidth: "200px" }}
          />
        </Field>
        <Field label="Reason" htmlFor="expiry-reason" error={problems.reason} required>
          <Textarea
            {...fieldAria("expiry-reason", problems.reason, true)}
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        {day && willExpire && !wasExpired && (
          <Notice tone="caution" title="These units become expired stock at once">
            {qty(batch.quantity_on_hand)} units can no longer be dispensed and are left to be written off.
          </Notice>
        )}
        {day && !willExpire && wasExpired && (
          <Notice tone="caution" title="Expired units become usable again">
            Dispensing will take from this batch. Check the date on the pack before going ahead.
          </Notice>
        )}
      </Box>
    </Dialog>
  );
}
