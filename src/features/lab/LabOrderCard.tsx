"use client";

import { useState, type ReactNode } from "react";
import type { LabOrder, LabOrderItem, LabResultVersion } from "@/api/types";
import {
  Button,
  DateTimeText,
  Dialog,
  ErrorNotice,
  InvoiceStatusMark,
  LoadingBlock,
  Person,
  StatusMark,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { priorityLabel, sampleTypeLabel } from "@/lib/labels";
import { useResultHistory } from "./api";
import { FlagMark, LabItemStatusMark, referenceOf } from "./shared";
import Box from "@mui/material/Box";

/** Who asked for the tests: the doctor here, or the outside doctor on the paper. */
export function orderedFor(order: Pick<LabOrder, "ordering_doctor" | "referred_by">) {
  if (order.ordering_doctor) return order.ordering_doctor.full_name;
  if (order.referred_by) return `${order.referred_by} (outside)`;
  return "Not recorded";
}

/**
 * One lab order: who asked for it and why, its bill, and each test with its state,
 * rejected samples and the results this reader may see. `actions` adds buttons to the
 * header; `itemActions` to each test.
 */
export function LabOrderCard({
  order,
  actions,
  itemActions,
  showPatient,
  invoiceHref,
}: {
  order: LabOrder;
  actions?: ReactNode;
  itemActions?: (item: LabOrderItem) => ReactNode;
  showPatient?: boolean;
  /** Where the bill opens (only for people who read invoices). */
  invoiceHref?: string | null;
}) {
  return (
    <Box component="article" aria-label={`Lab order ${order.number}`} sx={{ border: 1, borderColor: "divider", borderRadius: 2, p: 2 }}>
      <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start", flexWrap: "wrap", justifyContent: "space-between" }}>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
            <Box component="h3" sx={{ m: 0, typography: "subtitle1", fontWeight: 600, fontFamily: "monospace" }}>
              {order.number}
            </Box>
            {order.priority === "urgent" && <StatusMark tone="alert">{priorityLabel.urgent}</StatusMark>}
            {showPatient && (
              <Box component="span" sx={{ typography: "body2" }}>
                {order.patient.full_name} · {order.patient.patient_number}
              </Box>
            )}
          </Box>
          <Box sx={{ typography: "body2", color: "text.secondary", mt: 0.5 }}>
            {order.ordering_doctor && order.ordering_doctor.full_name === order.ordered_by.full_name ? (
              <>Ordered by {order.ordering_doctor.full_name}</>
            ) : (
              <>
                For {orderedFor(order)} · ordered by <Person person={order.ordered_by} />
              </>
            )}
            , <DateTimeText iso={order.ordered_at} />
          </Box>
          {order.clinical_info && (
            <Box sx={{ typography: "body2", mt: 0.5 }}>
              <Box component="span" sx={{ color: "text.secondary" }}>
                Why:{" "}
              </Box>
              {order.clinical_info}
            </Box>
          )}
          <Box sx={{ typography: "body2", mt: 0.5, display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
            {order.invoice ? (
              <>
                <span>Bill</span>
                {invoiceHref ? <TextLink href={invoiceHref}>{order.invoice.number}</TextLink> : <span>{order.invoice.number}</span>}
                <InvoiceStatusMark status={order.invoice.status} />
              </>
            ) : (
              <StatusMark tone="caution">Not billed yet</StatusMark>
            )}
          </Box>
        </Box>
        {actions && <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>{actions}</Box>}
      </Box>
      <Box component="ul" sx={{ m: 0, mt: 1.5, p: 0, listStyle: "none", "& > li + li": { borderTop: 1, borderColor: "divider" } }}>
        {order.items.map((item) => (
          <ItemRow key={item.id} order={order} item={item} actions={itemActions?.(item)} />
        ))}
      </Box>
    </Box>
  );
}

function ItemRow({ order, item, actions }: { order: LabOrder; item: LabOrderItem; actions?: ReactNode }) {
  const [history, setHistory] = useState(false);
  const shown = item.result;
  // A clinician sees the last verified version while an amendment waits (guide 3.17).
  const amendmentWaiting = item.status === "entered" && !!shown?.verification;
  return (
    <Box component="li" sx={{ py: 1.5 }}>
      <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", flexWrap: { xs: "wrap", sm: "nowrap" }, justifyContent: "space-between" }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
            <Box component="span" sx={{ fontWeight: 500, textDecoration: item.status === "cancelled" ? "line-through" : undefined }}>
              {item.lab_test.name}
            </Box>
            <Box component="span" sx={{ typography: "caption", color: "text.secondary" }}>
              {item.lab_test.code} · {sampleTypeLabel[item.lab_test.sample_type]}
            </Box>
            <LabItemStatusMark status={item.status} />
          </Box>
          {item.collected_at && (
            <Box sx={{ typography: "caption", color: "text.secondary", mt: 0.25 }}>
              Sample taken <DateTimeText iso={item.collected_at} /> by <Person person={item.collected_by} />
            </Box>
          )}
          {item.status === "cancelled" && (
            <Box sx={{ typography: "caption", color: "text.secondary", mt: 0.25 }}>
              Cancelled <DateTimeText iso={item.cancelled_at} /> by <Person person={item.cancelled_by} />
              {item.cancel_reason ? `: ${item.cancel_reason}` : ""}
            </Box>
          )}
        </Box>
        {actions && <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", justifyContent: "flex-end", flexShrink: 0 }}>{actions}</Box>}
      </Box>

      {item.rejections.length > 0 && (
        <Box sx={{ mt: 1, p: 1.25, borderRadius: 1.5, bgcolor: "warning.container", typography: "body2" }}>
          <Box sx={{ fontWeight: 500 }}>
            {item.rejections.length === 1 ? "A sample couldn't be used" : `${item.rejections.length} samples couldn't be used`}
            {item.status === "ordered" ? ": a new sample is needed." : "."}
          </Box>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {item.rejections.map((r) => (
              <li key={r.rejected_at}>
                {r.reason ?? "Rejected"}: taken <DateTimeText iso={r.collected_at} /> by <Person person={r.collected_by} />, rejected by{" "}
                <Person person={r.rejected_by} />
              </li>
            ))}
          </Box>
        </Box>
      )}

      {shown && (
        <Box sx={{ mt: 1 }}>
          <ResultValues version={shown} label={`${item.lab_test.name} results`} />
          <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", mt: 0.75, typography: "caption", color: "text.secondary" }}>
            <span>
              Entered by <Person person={shown.recorded_by} />, <DateTimeText iso={shown.recorded_at} />
              {shown.version > 1 && ` (version ${shown.version})`}
            </span>
            {shown.verification ? (
              <span>
                Verified by <Person person={shown.verification.verified_by} />, <DateTimeText iso={shown.verification.verified_at} />
              </span>
            ) : (
              <StatusMark tone="caution">Not verified yet: not released to clinicians</StatusMark>
            )}
            {shown.acknowledgement && (
              <span>
                Seen by <Person person={shown.acknowledgement.acknowledged_by} />, <DateTimeText iso={shown.acknowledgement.acknowledged_at} />
              </span>
            )}
            <Button size="sm" variant="ghost" onClick={() => setHistory(true)} aria-label={`Result history of ${item.lab_test.name}`}>
              History
            </Button>
          </Box>
          {amendmentWaiting && (
            <Box sx={{ mt: 1 }}>
              <StatusMark tone="caution">An amended result is waiting for verification; this is the last verified one</StatusMark>
            </Box>
          )}
        </Box>
      )}
      {history && <HistoryDialog order={order} item={item} onClose={() => setHistory(false)} />}
    </Box>
  );
}

/** One version's values: the flag is a word next to the value, never colour alone. */
export function ResultValues({
  version,
  label,
}: {
  version: Pick<LabResultVersion, "values" | "comment" | "change_reason">;
  /** Names the table for screen readers, e.g. "CBC results, version 2". */
  label: string;
}) {
  return (
    <>
      <Table label={label}>
        <THead>
          <tr>
            <TH>Value</TH>
            <TH>Result</TH>
            <TH>Reference</TH>
          </tr>
        </THead>
        <TBody>
          {version.values.map((v) => (
            <TR key={v.name}>
              <TD>{v.name}</TD>
              <TD sx={{ fontVariantNumeric: "tabular-nums", fontWeight: v.flag === "low" || v.flag === "high" ? 600 : undefined }}>
                {v.value}
                {v.unit ? ` ${v.unit}` : ""}
                <FlagMark flag={v.flag} />
              </TD>
              <TD sx={{ color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>
                {referenceOf(v)}
                {v.unit && (v.reference_low != null || v.reference_high != null) && !v.reference_text ? ` ${v.unit}` : ""}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {version.comment && (
        <Box sx={{ typography: "body2", mt: 0.75 }}>
          <Box component="span" sx={{ color: "text.secondary" }}>
            Comment:{" "}
          </Box>
          {version.comment}
        </Box>
      )}
      {version.change_reason && (
        <Box sx={{ typography: "body2", mt: 0.5 }}>
          <Box component="span" sx={{ color: "text.secondary" }}>
            Amended:{" "}
          </Box>
          {version.change_reason}
        </Box>
      )}
    </>
  );
}

function HistoryDialog({ order, item, onClose }: { order: LabOrder; item: LabOrderItem; onClose: () => void }) {
  const history = useResultHistory(order.id, item.id, true);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title={`${item.lab_test.name}: result history`} description={`${order.number}, oldest first. Nothing is ever overwritten: an amendment adds a version.`}>
      {history.error ? (
        <ErrorNotice error={history.error} onRetry={() => history.refetch()} />
      ) : !history.data ? (
        <LoadingBlock label="Loading the result history" />
      ) : history.data.length === 0 ? (
        <Box sx={{ typography: "body2", color: "text.secondary" }}>No results you may see yet.</Box>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
          {history.data.map((v) => (
            <Box key={v.version} component="section" aria-label={`Version ${v.version}`}>
              <Box sx={{ typography: "subtitle2", mb: 0.5 }}>
                Version {v.version} · entered by <Person person={v.recorded_by} />, <DateTimeText iso={v.recorded_at} />
              </Box>
              <ResultValues version={v} label={`${item.lab_test.name}, version ${v.version}`} />
              <Box sx={{ typography: "caption", color: "text.secondary", mt: 0.5 }}>
                {v.verification ? (
                  <>
                    Verified by <Person person={v.verification.verified_by} />, <DateTimeText iso={v.verification.verified_at} />
                  </>
                ) : (
                  "Not verified"
                )}
                {v.acknowledgement && (
                  <>
                    {" · "}seen by <Person person={v.acknowledgement.acknowledged_by} />, <DateTimeText iso={v.acknowledgement.acknowledged_at} />
                  </>
                )}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Dialog>
  );
}
