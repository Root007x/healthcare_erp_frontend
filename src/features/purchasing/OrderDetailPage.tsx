"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { PurchaseOrder } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { PdfButton } from "@/components/print/PdfButton";
import { Guard } from "@/components/shell/Guard";
import {
  Button,
  ConfirmDialog,
  DateTimeText,
  DayText,
  ErrorNotice,
  Ident,
  KeyValues,
  LoadingBlock,
  MoneyText,
  Notice,
  PageHeader,
  ReasonDialog,
  Section,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { MedicineName, qty } from "@/features/pharmacy/shared";
import { invalidateStock } from "@/features/pharmacy/api";
import { PURCHASING_READERS, fetchOrder, invalidatePurchasing, purchasingKeys, useOrder } from "./api";
import { ReceiveDialog } from "./ReceiveDialog";
import { OrderStatus } from "./shared";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

/** One purchase order: who does what next follows guide 3.10's separation of duties. */
export function OrderDetailPage() {
  return (
    <Guard any={PURCHASING_READERS}>
      <Detail />
    </Guard>
  );
}

type Action = "submit" | "approve" | "reject" | "cancel" | "close" | "receive" | null;

function Detail() {
  const { orderId } = useParams<{ orderId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { can, user } = useAuth();
  const { data: o, error, refetch } = useOrder(orderId);
  const [action, setAction] = useState<Action>(null);

  if (error) return <ErrorNotice error={error} onRetry={() => refetch()} />;
  if (!o) return <LoadingBlock label="Opening the order" />;

  const mine = o.created_by.id === user?.id;
  const approvedByMe = o.approved_by?.id === user?.id;
  const outstanding = o.lines.reduce((s, l) => s + l.outstanding, 0);

  /** Submit, approve and cancel need no input: send, then show the order the server returns. */
  const post = async (path: string, done: string, body?: unknown) => {
    try {
      const next = await api.post<PurchaseOrder>(`/purchase-orders/${o.id}/${path}`, body ?? {});
      invalidatePurchasing(qc, next);
      toast.success(done);
    } catch (err) {
      // These change one order's state and are safe to check: reload it either way.
      void qc.invalidateQueries({ queryKey: purchasingKeys.order(o.id) });
      throw err;
    }
  };

  return (
    <>
      <PageHeader
        back={{ href: "/pharmacy/orders", label: "Purchase orders" }}
        title={
          <Box component="span" sx={{ display: "inline-flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1.5 }}>
            <span>Purchase order</span>
            <Ident copy>{o.number}</Ident>
          </Box>
        }
        meta={
          <>
            <OrderStatus order={o} />
            <span>
              {can("purchasing:order") || can("purchasing:approve") ? (
                <TextLink href={`/pharmacy/suppliers/${o.supplier.id}`} sx={{ fontWeight: 500 }}>
                  {o.supplier.name}
                </TextLink>
              ) : (
                o.supplier.name
              )}
            </span>
          </>
        }
        actions={
          <>
            {o.status === "approved" && (
              <PdfButton path={`/purchase-orders/${o.id}/pdf`} filename={`${o.number}.pdf`}>
                Print order
              </PdfButton>
            )}
            {o.status !== "approved" && o.status !== "cancelled" && (
              <PdfButton path={`/purchase-orders/${o.id}/pdf`} filename={`${o.number}-draft.pdf`} variant="secondary">
                Print to check
              </PdfButton>
            )}
          </>
        }
      />

      <Stack spacing={2.5}>
        <NextStep
          order={o}
          mine={mine}
          approvedByMe={approvedByMe}
          outstanding={outstanding}
          onAction={setAction}
          onEdit={() => router.push(`/pharmacy/orders/${o.id}/edit`)}
        />

        <Section title="Order">
          <KeyValues
            columns={3}
            items={[
              { label: "Written", value: <Who iso={o.created_at} name={o.created_by.full_name} /> },
              { label: "Submitted", value: o.submitted_at ? <DateTimeText iso={o.submitted_at} /> : "Not yet" },
              {
                label: "Approved",
                value: o.approved_at ? <Who iso={o.approved_at} name={o.approved_by?.full_name} /> : "Not yet",
              },
              ...(o.closed_at
                ? [{ label: "Closed", value: <Who iso={o.closed_at} name={o.closed_by?.full_name} /> }, { label: "Why it was closed", value: o.close_reason, wide: true }]
                : []),
              {
                label: "Order value",
                value: o.ordered_value ? <MoneyText amount={o.ordered_value} strong /> : "Not every cost is agreed",
              },
              {
                label: "Received so far",
                value: !o.deliveries.length ? "Nothing yet" : o.received_value ? <MoneyText amount={o.received_value} /> : "Some costs unknown",
              },
              ...(o.note ? [{ label: "Note for the supplier", value: o.note, wide: true }] : []),
            ]}
          />
        </Section>

        <Section title="Medicines">
          <Table label="Medicines on this order">
            <THead>
              <tr>
                <TH>Medicine</TH>
                <TH align="right">Ordered</TH>
                <TH align="right">Unit cost</TH>
                <TH align="right">Arrived</TH>
                <TH align="right">Still to come</TH>
              </tr>
            </THead>
            <TBody>
              {o.lines.map((l) => (
                <TR key={l.id}>
                  <TD>
                    <MedicineName medicine={l.medicine} />
                    {l.deliveries.length > 0 && (
                      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2, typography: "caption", color: "text.secondary" }}>
                        {l.deliveries.map((d) => (
                          <li key={`${d.delivery_number}-${d.batch_id}`}>
                            {qty(d.quantity)} in batch{" "}
                            {can("pharmacy:read") ? (
                              <TextLink href={`/pharmacy/batches/${d.batch_id}`}>{d.batch_number}</TextLink>
                            ) : (
                              d.batch_number
                            )}
                            , expires <DayText day={d.expiry_date} />, on {d.delivery_number}
                            {d.unit_cost && !l.unit_cost && (
                              <>
                                {" "}
                                at <MoneyText amount={d.unit_cost} /> each
                              </>
                            )}
                            {d.unit_cost && l.unit_cost && d.unit_cost !== l.unit_cost && (
                              <Box component="span" sx={{ color: "warning.dark", fontWeight: 500 }}>
                                {" "}
                                at <MoneyText amount={d.unit_cost} /> each, not the agreed <MoneyText amount={l.unit_cost} />
                              </Box>
                            )}
                          </li>
                        ))}
                      </Box>
                    )}
                  </TD>
                  <TD align="right">{qty(l.quantity)}</TD>
                  <TD align="right">{l.unit_cost ? <MoneyText amount={l.unit_cost} /> : "To agree"}</TD>
                  <TD align="right">{qty(l.received)}</TD>
                  <TD align="right">{o.status === "approved" ? qty(l.outstanding) : "–"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Section>

        {o.deliveries.length > 0 && (
          <Section title={`Deliveries (${o.deliveries.length})`}>
            <Table label="Deliveries">
              <THead>
                <tr>
                  <TH>Delivery</TH>
                  <TH>Supplier&apos;s challan</TH>
                  <TH>Received</TH>
                  <TH align="right">Units</TH>
                </tr>
              </THead>
              <TBody>
                {o.deliveries.map((d) => (
                  <TR key={d.id}>
                    <TD>
                      <Ident>{d.number}</Ident>
                      {d.note && <Box sx={{ typography: "caption", color: "text.secondary" }}>{d.note}</Box>}
                    </TD>
                    <TD>{d.challan_number}</TD>
                    <TD>
                      <Who iso={d.received_at} name={d.received_by.full_name} />
                    </TD>
                    <TD align="right">{qty(d.lines.reduce((s, x) => s + x.quantity, 0))}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Section>
        )}
      </Stack>

      <ConfirmDialog
        open={action === "submit"}
        onOpenChange={(v) => !v && setAction(null)}
        title={`Submit ${o.number} for approval?`}
        consequence="Someone with the right to approve orders checks it. You can't change it while it waits, but you can cancel it."
        confirmLabel="Submit for approval"
        onConfirm={() => post("submit", `${o.number} is waiting for approval`)}
      />
      <ConfirmDialog
        open={action === "approve"}
        onOpenChange={(v) => !v && setAction(null)}
        title={`Approve ${o.number}?`}
        consequence={
          <>
            {o.supplier.name} can be sent this order, and the pharmacy receives the goods against it.
            {o.ordered_value ? (
              <>
                {" "}
                Its value is <MoneyText amount={o.ordered_value} strong />.
              </>
            ) : (
              " Not every cost is agreed yet."
            )}{" "}
            You won&apos;t be able to receive its deliveries yourself.
          </>
        }
        confirmLabel="Approve order"
        onConfirm={() => post("approve", `${o.number} approved`)}
      />
      <ConfirmDialog
        open={action === "cancel"}
        onOpenChange={(v) => !v && setAction(null)}
        title={`Cancel ${o.number}?`}
        consequence="It stays on the list as cancelled. This can't be undone; write a new order if it's needed after all."
        confirmLabel="Cancel order"
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={() => post("cancel", `${o.number} cancelled`)}
      />
      <ReasonDialog
        open={action === "reject"}
        onOpenChange={(v) => !v && setAction(null)}
        title={`Send ${o.number} back?`}
        consequence={`It goes back to ${o.created_by.full_name ?? "its author"} as a draft, with your reason, to change and submit again.`}
        label="What needs changing"
        confirmLabel="Send back"
        onConfirm={(reason) => post("reject", `${o.number} sent back`, { reason })}
      />
      <ReasonDialog
        open={action === "close"}
        onOpenChange={(v) => !v && setAction(null)}
        title={`Close ${o.number}?`}
        consequence={
          outstanding > 0
            ? `${qty(outstanding)} units haven't arrived and won't be expected any more. Deliveries can't be received against a closed order.`
            : "Nothing more is expected on it."
        }
        label="Why close it"
        confirmLabel="Close order"
        onConfirm={(reason) => post("close", `${o.number} closed`, { reason })}
      />
      {action === "receive" && (
        <ReceiveDialog
          order={o}
          onClose={() => setAction(null)}
          onReceived={(next) => {
            invalidatePurchasing(qc, next);
            invalidateStock(qc);
          }}
          recheck={() => fetchOrder(o.id)}
        />
      )}
    </>
  );
}

function Who({ iso, name }: { iso: string; name?: string | null }) {
  return (
    <>
      <DateTimeText iso={iso} />
      {name && <Box sx={{ typography: "caption", color: "text.secondary" }}>by {name}</Box>}
    </>
  );
}

/**
 * What can happen to the order now, for this person. The server decides; this predicts its
 * separation-of-duty refusals (author, approver, receiver) so nobody clicks into a 403.
 */
function NextStep({
  order: o,
  mine,
  approvedByMe,
  outstanding,
  onAction,
  onEdit,
}: {
  order: PurchaseOrder;
  mine: boolean;
  approvedByMe: boolean;
  outstanding: number;
  onAction: (a: Action) => void;
  onEdit: () => void;
}) {
  const { can } = useAuth();
  const author = o.created_by.full_name ?? "its author";

  if (o.status === "draft") {
    return (
      <Step
        tone={o.rejection_reason ? "caution" : "info"}
        title={o.rejection_reason ? "Sent back by the approver" : "Draft"}
        actions={
          mine &&
          can("purchasing:order") && (
            <>
              <Button variant="primary" onClick={() => onAction("submit")}>
                Submit for approval
              </Button>
              <Button onClick={onEdit}>Change</Button>
              <Button variant="quiet-danger" onClick={() => onAction("cancel")}>
                Cancel order
              </Button>
            </>
          )
        }
      >
        {o.rejection_reason ?? (mine ? "Only you can change or submit it." : `Only ${author}, who wrote it, can change or submit it.`)}
      </Step>
    );
  }
  if (o.status === "submitted") {
    const approver = can("purchasing:approve") && !mine;
    return (
      <Step
        tone="caution"
        title="Waiting for approval"
        actions={
          <>
            {approver && (
              <>
                <Button variant="primary" onClick={() => onAction("approve")}>
                  Approve
                </Button>
                <Button onClick={() => onAction("reject")}>Send back</Button>
              </>
            )}
            {mine && can("purchasing:order") && (
              <Button variant="quiet-danger" onClick={() => onAction("cancel")}>
                Cancel order
              </Button>
            )}
          </>
        }
      >
        {mine
          ? can("purchasing:approve")
            ? "You wrote it, so someone else approves it."
            : "Someone with the right to approve orders checks it next."
          : approver
            ? `Written by ${author}. Check the medicines, units and costs before approving.`
            : "Someone with the right to approve orders checks it next."}
      </Step>
    );
  }
  if (o.status === "approved") {
    const receiver = can("pharmacy:manage");
    const closer = can("purchasing:order") || can("purchasing:approve");
    if (o.fully_received) {
      return (
        <Step tone="calm" title="Everything has arrived">
          Every medicine on this order is in stock.
        </Step>
      );
    }
    return (
      <Step
        tone="info"
        title={`${qty(outstanding)} units still to come`}
        actions={
          <>
            {receiver && (
              <Button
                variant="primary"
                onClick={() => onAction("receive")}
                disabledReason={approvedByMe ? "You approved this order, so someone else receives its deliveries." : null}
              >
                Receive a delivery
              </Button>
            )}
            {closer && <Button onClick={() => onAction("close")}>Close order</Button>}
          </>
        }
      >
        {receiver
          ? "Receive each delivery as it arrives, against the supplier's challan. Close the order if the rest won't come."
          : "The pharmacy receives the deliveries as they arrive."}
      </Step>
    );
  }
  return null;
}

function Step({
  tone,
  title,
  actions,
  children,
}: {
  tone: "info" | "caution" | "calm";
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Notice tone={tone} title={title}>
      {children}
      {actions && <Box sx={{ mt: 1.5, display: "flex", flexWrap: "wrap", gap: 1 }}>{actions}</Box>}
    </Notice>
  );
}
