"use client";

import type { ImagingItemStatus, ImagingModality } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Field,
  LoadingBlock,
  PageHeader,
  Pagination,
  Select,
  StatusMark,
  Table,
  TBody,
  TD,
  TextLink,
  TH,
  THead,
  Toolbar,
  TR,
  fieldAria,
} from "@/components/ui";
import { useOffset, useSearchParamState } from "@/lib/hooks";
import { imagingModalityLabel, options, priorityLabel } from "@/lib/labels";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { useImagingWorklist } from "./api";
import { orderedFor } from "./ImagingOrderCard";
import { examLabel, ImagingItemStatusMark } from "./shared";
import Box from "@mui/material/Box";

const LIMIT = 50;

/** What the worklist shows; the default is every open exam (the server's default). */
const VIEWS: { value: string; label: string; status: ImagingItemStatus[] }[] = [
  { value: "open", label: "Everything open", status: [] },
  { value: "ordered", label: "Waiting for the exam", status: ["ordered"] },
  { value: "reporting", label: "To report and sign", status: ["performed", "reported"] },
  { value: "performed", label: "Waiting for the report", status: ["performed"] },
  { value: "reported", label: "Waiting for signature", status: ["reported"] },
  { value: "signed", label: "Signed", status: ["signed"] },
];

/**
 * Imaging's worklist (guide 3.16 step 3, `imaging:perform` or `imaging:report`): orders
 * with an exam in the chosen states, urgent first, then oldest first; one room filters by
 * kind of exam. It never holds a report: open an order to read or write one (that read
 * is recorded for the patient). A radiologist starts at the exams to report and sign.
 */
export function ImagingWorklistPage() {
  return (
    <Guard any={["imaging:perform", "imaging:report"]}>
      <Worklist />
    </Guard>
  );
}

function Worklist() {
  const { can } = useAuth();
  const [viewParam, setView] = useSearchParamState("view", can("imaging:report") ? "reporting" : "open");
  const [modalityParam, setModality] = useSearchParamState("modality");
  const [priorityParam, setPriority] = useSearchParamState("priority");
  const [offset, setOffset] = useOffset();
  const view = VIEWS.find((v) => v.value === viewParam) ?? VIEWS[0];
  const modality = modalityParam in imagingModalityLabel ? (modalityParam as ImagingModality) : "";
  const priority = priorityParam === "urgent" ? "urgent" : "";
  const { data, error, isPending, isFetching, refetch } = useImagingWorklist({ status: view.status, modality, priority, offset });

  return (
    <>
      <PageHeader
        title="Imaging worklist"
        description="Urgent orders first, then the oldest. An exam is done only once the order is billed. Reports reach clinicians when a doctor signs them."
      />
      <Toolbar>
        <Field label="Show" htmlFor="img-view">
          <Select {...fieldAria("img-view")} value={view.value} onChange={(e) => setView(e.target.value, { offset: null })} sx={{ width: 240 }}>
            {VIEWS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Kind" htmlFor="img-modality-filter">
          <Select {...fieldAria("img-modality-filter")} value={modality} onChange={(e) => setModality(e.target.value || null, { offset: null })} sx={{ width: 180 }}>
            <option value="">Every kind</option>
            {options(imagingModalityLabel).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priority" htmlFor="img-priority-filter">
          <Select {...fieldAria("img-priority-filter")} value={priority} onChange={(e) => setPriority(e.target.value || null, { offset: null })} sx={{ width: 180 }}>
            <option value="">Any priority</option>
            <option value="urgent">Urgent only</option>
          </Select>
        </Field>
      </Toolbar>

      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading the imaging worklist" />
      ) : data.items.length === 0 ? (
        <EmptyState title="Nothing here">No orders have an exam in this state{priority ? " at urgent priority" : ""}.</EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {error && <ErrorNotice compact error={error} onRetry={() => refetch()} sx={{ mb: 2 }} />}
          <Table label="Imaging worklist">
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Patient</TH>
                <TH>Exams</TH>
                <TH>Ordered</TH>
                <TH>Bill</TH>
                <TH>
                  <Box component="span" sx={visuallyHidden}>
                    Open
                  </Box>
                </TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((o) => {
                const billed = !!o.invoice && o.invoice.status !== "void";
                const waiting = o.items.some((i) => i.status === "ordered");
                return (
                  <TR key={o.id}>
                    <TD sx={{ whiteSpace: "nowrap" }}>
                      <TextLink href={`/imaging/orders/${o.id}`}>{o.number}</TextLink>
                      {o.priority === "urgent" && (
                        <Box sx={{ mt: 0.5 }}>
                          <StatusMark tone="alert">{priorityLabel.urgent}</StatusMark>
                        </Box>
                      )}
                    </TD>
                    <TD>
                      <Box sx={{ fontWeight: 500 }}>{o.patient.full_name}</Box>
                      <Box sx={{ typography: "caption", color: "text.secondary", fontFamily: "monospace" }}>{o.patient.patient_number}</Box>
                    </TD>
                    <TD>
                      <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none", "& > li + li": { mt: 0.5 } }}>
                        {o.items.map((i) => (
                          <Box component="li" key={i.id} sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                            <Box component="span" sx={{ typography: "body2", textDecoration: i.status === "cancelled" ? "line-through" : undefined }}>
                              {examLabel(i.exam_name, i.side)}
                            </Box>
                            <ImagingItemStatusMark status={i.status} />
                          </Box>
                        ))}
                      </Box>
                    </TD>
                    <TD>
                      <DateTimeText iso={o.ordered_at} />
                      <Box sx={{ typography: "caption", color: "text.muted" }}>{orderedFor(o)}</Box>
                    </TD>
                    <TD>
                      {billed ? (
                        <StatusMark tone="calm">Billed</StatusMark>
                      ) : (
                        <StatusMark tone={waiting ? "caution" : "muted"}>Not billed</StatusMark>
                      )}
                    </TD>
                    <TD>
                      <ButtonLink size="sm" variant="ghost" href={`/imaging/orders/${o.id}`} aria-label={`Open ${o.number}`}>
                        Open
                      </ButtonLink>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="orders" />
        </Box>
      )}
    </>
  );
}
