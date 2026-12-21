"use client";

import type { LabItemStatus } from "@/api/types";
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
import { visuallyHidden } from "@/theme/visuallyHidden";
import { priorityLabel } from "@/lib/labels";
import { useLabWorklist } from "./api";
import { orderedFor } from "./LabOrderCard";
import { LabItemStatusMark } from "./shared";
import Box from "@mui/material/Box";

const LIMIT = 50;

/** What the worklist shows; the default is every open test (the server's default). */
const VIEWS: { value: string; label: string; status: LabItemStatus[] }[] = [
  { value: "", label: "Everything open", status: [] },
  { value: "ordered", label: "Waiting for the sample", status: ["ordered"] },
  { value: "collected", label: "Waiting for results", status: ["collected"] },
  { value: "entered", label: "Waiting for verification", status: ["entered"] },
  { value: "verified", label: "Verified", status: ["verified"] },
];

/**
 * The lab's worklist (guide 3.0, `lab:process`): orders with a test in the chosen
 * states, urgent first, then oldest first. It never holds results: open an order to
 * read or enter them (that read is recorded for the patient).
 */
export function LabWorklistPage() {
  return (
    <Guard all={["lab:process"]}>
      <Worklist />
    </Guard>
  );
}

function Worklist() {
  const [viewParam, setView] = useSearchParamState("view");
  const [priorityParam, setPriority] = useSearchParamState("priority");
  const [offset, setOffset] = useOffset();
  const view = VIEWS.find((v) => v.value === viewParam) ?? VIEWS[0];
  const priority = priorityParam === "urgent" ? "urgent" : "";
  const { data, error, isPending, isFetching, refetch } = useLabWorklist({ status: view.status, priority, offset });

  return (
    <>
      <PageHeader
        title="Lab worklist"
        description="Urgent orders first, then the oldest. A sample is taken only once the order is billed. Results reach clinicians when someone other than whoever entered them verifies them."
      />
      <Toolbar>
        <Field label="Show" htmlFor="lab-view">
          <Select {...fieldAria("lab-view")} value={view.value} onChange={(e) => setView(e.target.value || null, { offset: null })} sx={{ width: 240 }}>
            {VIEWS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priority" htmlFor="lab-priority-filter">
          <Select {...fieldAria("lab-priority-filter")} value={priority} onChange={(e) => setPriority(e.target.value || null, { offset: null })} sx={{ width: 180 }}>
            <option value="">Any priority</option>
            <option value="urgent">Urgent only</option>
          </Select>
        </Field>
      </Toolbar>

      {error && !data ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading the lab worklist" />
      ) : data.items.length === 0 ? (
        <EmptyState title="Nothing here">No orders have a test in this state{priority ? " at urgent priority" : ""}.</EmptyState>
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          {error && <ErrorNotice compact error={error} onRetry={() => refetch()} sx={{ mb: 2 }} />}
          <Table label="Lab worklist">
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Patient</TH>
                <TH>Tests</TH>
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
                const waitingForSample = o.items.some((i) => i.status === "ordered");
                return (
                  <TR key={o.id}>
                    <TD sx={{ whiteSpace: "nowrap" }}>
                      <TextLink href={`/lab/orders/${o.id}`}>{o.number}</TextLink>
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
                              {i.lab_test.name}
                            </Box>
                            <LabItemStatusMark status={i.status} />
                            {i.rejections.length > 0 && i.status === "ordered" && <StatusMark tone="caution">New sample needed</StatusMark>}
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
                        <StatusMark tone={waitingForSample ? "caution" : "muted"}>Not billed</StatusMark>
                      )}
                    </TD>
                    <TD>
                      <ButtonLink size="sm" variant="ghost" href={`/lab/orders/${o.id}`} aria-label={`Open ${o.number}`}>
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
