"use client";

import { useState, type ReactNode } from "react";
import type { ImagingOrder, ImagingOrderItem, ImagingReportVersion } from "@/api/types";
import {
  Button,
  DateTimeText,
  Dialog,
  ErrorNotice,
  InvoiceStatusMark,
  LoadingBlock,
  Person,
  StatusMark,
  TextLink,
} from "@/components/ui";
import { imagingModalityLabel, priorityLabel } from "@/lib/labels";
import { useReportHistory } from "./api";
import { examLabel, ImagingItemStatusMark } from "./shared";
import Box from "@mui/material/Box";

/** Who asked for the exams: the doctor here, or the outside doctor on the paper. */
export function orderedFor(order: Pick<ImagingOrder, "ordering_doctor" | "referred_by">) {
  if (order.ordering_doctor) return order.ordering_doctor.full_name;
  if (order.referred_by) return `${order.referred_by} (outside)`;
  return "Not recorded";
}

/**
 * One imaging order: who asked for it and why, its bill, and each exam with its state
 * and the report this reader may see. `actions` adds buttons to the header;
 * `itemActions` to each exam.
 */
export function ImagingOrderCard({
  order,
  actions,
  itemActions,
  invoiceHref,
}: {
  order: ImagingOrder;
  actions?: ReactNode;
  itemActions?: (item: ImagingOrderItem) => ReactNode;
  /** Where the bill opens (only for people who read invoices). */
  invoiceHref?: string | null;
}) {
  return (
    <Box component="article" aria-label={`Imaging order ${order.number}`} sx={{ border: 1, borderColor: "divider", borderRadius: 2, p: 2 }}>
      <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start", flexWrap: "wrap", justifyContent: "space-between" }}>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
            <Box component="h3" sx={{ m: 0, typography: "subtitle1", fontWeight: 600, fontFamily: "monospace" }}>
              {order.number}
            </Box>
            {order.priority === "urgent" && <StatusMark tone="alert">{priorityLabel.urgent}</StatusMark>}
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
                Question:{" "}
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

function ItemRow({ order, item, actions }: { order: ImagingOrder; item: ImagingOrderItem; actions?: ReactNode }) {
  const [history, setHistory] = useState(false);
  const report = item.report;
  // Clinicians keep seeing the last signed version while an amendment waits (guide 3.16).
  const amendmentWaiting = item.status === "reported" && !!report?.signature;
  return (
    <Box component="li" sx={{ py: 1.5 }}>
      <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", flexWrap: { xs: "wrap", sm: "nowrap" }, justifyContent: "space-between" }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
            <Box component="span" sx={{ fontWeight: 500, textDecoration: item.status === "cancelled" ? "line-through" : undefined }}>
              {examLabel(item.exam_name, item.side)}
            </Box>
            <Box component="span" sx={{ typography: "caption", color: "text.secondary" }}>
              {item.exam.code} · {imagingModalityLabel[item.exam.modality]}
            </Box>
            <ImagingItemStatusMark status={item.status} />
          </Box>
          {item.performed_at && (
            <Box sx={{ typography: "caption", color: "text.secondary", mt: 0.25 }}>
              Done <DateTimeText iso={item.performed_at} /> by <Person person={item.performed_by} />
              {item.pregnancy_checked ? "; asked about pregnancy first" : ""}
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

      {report && (
        <Box sx={{ mt: 1 }}>
          <ReportText version={report} />
          <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", mt: 0.75, typography: "caption", color: "text.secondary" }}>
            <span>
              Written by <Person person={report.recorded_by} />, <DateTimeText iso={report.recorded_at} />
              {report.version > 1 && ` (version ${report.version})`}
            </span>
            {report.signature ? (
              <span>
                Signed by {report.signature.doctor.full_name}, <DateTimeText iso={report.signature.signed_at} />
              </span>
            ) : (
              <StatusMark tone="caution">Not signed yet: not released to clinicians</StatusMark>
            )}
            {report.acknowledgement && (
              <span>
                Seen by <Person person={report.acknowledgement.acknowledged_by} />, <DateTimeText iso={report.acknowledgement.acknowledged_at} />
              </span>
            )}
            <Button size="sm" variant="ghost" onClick={() => setHistory(true)} aria-label={`Report history of ${examLabel(item.exam_name, item.side)}`}>
              History
            </Button>
          </Box>
          {amendmentWaiting && (
            <Box sx={{ mt: 1 }}>
              <StatusMark tone="caution">An amended report is being prepared; this is the last signed one</StatusMark>
            </Box>
          )}
        </Box>
      )}
      {history && <HistoryDialog order={order} item={item} onClose={() => setHistory(false)} />}
    </Box>
  );
}

/** A report version: the impression first (what clinicians read), then the findings. */
export function ReportText({ version }: { version: Pick<ImagingReportVersion, "findings" | "impression" | "urgent_finding" | "change_reason"> }) {
  return (
    <Box sx={{ borderLeft: 3, borderColor: version.urgent_finding ? "error.main" : "divider", pl: 1.5 }}>
      {version.urgent_finding && (
        <Box sx={{ mb: 0.75 }}>
          <StatusMark tone="alert">Urgent finding</StatusMark>
        </Box>
      )}
      <Box sx={{ typography: "body2" }}>
        <Box component="span" sx={{ fontWeight: 600 }}>
          Impression:{" "}
        </Box>
        <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
          {version.impression}
        </Box>
      </Box>
      <Box sx={{ typography: "body2", mt: 0.75 }}>
        <Box component="span" sx={{ fontWeight: 600 }}>
          Findings:
        </Box>
        <Box sx={{ whiteSpace: "pre-wrap", color: "text.secondary" }}>{version.findings}</Box>
      </Box>
      {version.change_reason && (
        <Box sx={{ typography: "body2", mt: 0.75 }}>
          <Box component="span" sx={{ color: "text.secondary" }}>
            Amended:{" "}
          </Box>
          {version.change_reason}
        </Box>
      )}
    </Box>
  );
}

function HistoryDialog({ order, item, onClose }: { order: ImagingOrder; item: ImagingOrderItem; onClose: () => void }) {
  const history = useReportHistory(order.id, item.id, true);
  const label = examLabel(item.exam_name, item.side);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={`${label}: report history`}
      description={`${order.number}, oldest first. Nothing is ever overwritten: an amendment adds a version.`}
    >
      {history.error ? (
        <ErrorNotice error={history.error} onRetry={() => history.refetch()} />
      ) : !history.data ? (
        <LoadingBlock label="Loading the report history" />
      ) : history.data.length === 0 ? (
        <Box sx={{ typography: "body2", color: "text.secondary" }}>No report you may see yet.</Box>
      ) : (
        <Box sx={{ "& > :not(:last-child)": { mb: 2.5 } }}>
          {history.data.map((v) => (
            <Box key={v.version} component="section" aria-label={`Version ${v.version}`}>
              <Box sx={{ typography: "subtitle2", mb: 0.75 }}>
                Version {v.version} · written by <Person person={v.recorded_by} />, <DateTimeText iso={v.recorded_at} />
              </Box>
              <ReportText version={v} />
              <Box sx={{ typography: "caption", color: "text.secondary", mt: 0.75 }}>
                {v.signature ? (
                  <>
                    Signed by {v.signature.doctor.full_name}, <DateTimeText iso={v.signature.signed_at} />
                  </>
                ) : (
                  "Not signed"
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
