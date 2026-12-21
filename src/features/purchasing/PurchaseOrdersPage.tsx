"use client";

import { useRouter } from "next/navigation";
import type { PurchaseOrderStatus } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { Guard } from "@/components/shell/Guard";
import {
  ButtonLink,
  DateTimeText,
  EmptyState,
  ErrorNotice,
  Field,
  Ident,
  LoadingBlock,
  MoneyText,
  PageHeader,
  Pagination,
  Person,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  Toolbar,
  TR,
  fieldAria,
} from "@/components/ui";
import { useOffset, useSearchParamState } from "@/lib/hooks";
import { PURCHASING_READERS, useActiveSuppliers, useOrders } from "./api";
import { OrderStatus } from "./shared";
import Box from "@mui/material/Box";
import AddRounded from "@mui/icons-material/AddRounded";

const LIMIT = 50;

/** What the list shows: a status, or approved orders still waiting for goods. */
const VIEWS = [
  { value: "", label: "Every order" },
  { value: "submitted", label: "Waiting for approval" },
  { value: "arriving", label: "Still arriving" },
  { value: "draft", label: "Drafts" },
  { value: "approved", label: "Approved" },
  { value: "closed", label: "Closed" },
  { value: "cancelled", label: "Cancelled" },
] as const;

/** Purchase orders, newest first (guide 3.10). Approvers start at their inbox. */
export function PurchaseOrdersPage() {
  return (
    <Guard any={PURCHASING_READERS}>
      <Orders />
    </Guard>
  );
}

function Orders() {
  const router = useRouter();
  const { can } = useAuth();
  const [viewParam, setView] = useSearchParamState("view");
  const [supplierId, setSupplier] = useSearchParamState("supplier");
  const [offset, setOffset] = useOffset();
  const view = VIEWS.some((v) => v.value === viewParam) ? viewParam : "";
  const suppliers = useActiveSuppliers();
  const { data, error, isPending, isFetching, refetch } = useOrders({
    status: view === "arriving" || view === "" ? "" : (view as PurchaseOrderStatus),
    outstanding_only: view === "arriving",
    supplier_id: supplierId,
    offset,
    limit: LIMIT,
  });

  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Written by the pharmacy, approved by someone else, then received against as deliveries arrive."
        actions={
          can("purchasing:order") && (
            <ButtonLink variant="primary" href="/pharmacy/orders/new" icon={<AddRounded sx={{ fontSize: 16 }} />}>
              New order
            </ButtonLink>
          )
        }
      />
      <Toolbar>
        <Field label="Show" htmlFor="po-view">
          <Select
            {...fieldAria("po-view")}
            value={view}
            onChange={(e) => setView(e.target.value || null, { offset: null })}
            sx={{ width: "220px" }}
          >
            {VIEWS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Supplier" htmlFor="po-supplier">
          <Select
            {...fieldAria("po-supplier")}
            value={supplierId}
            onChange={(e) => setSupplier(e.target.value || null, { offset: null })}
            sx={{ width: "240px" }}
          >
            <option value="">Every supplier</option>
            {(suppliers.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      </Toolbar>

      {error ? (
        <ErrorNotice error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <LoadingBlock label="Loading purchase orders" />
      ) : data.items.length === 0 ? (
        <EmptyState title={view === "submitted" ? "Nothing is waiting for approval" : "No orders match"} />
      ) : (
        <Box sx={{ opacity: isFetching ? 0.7 : 1, transition: "opacity 150ms" }}>
          <Table label="Purchase orders">
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Supplier</TH>
                <TH>Status</TH>
                <TH>Written</TH>
                <TH align="right">Value</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((o) => (
                <TR key={o.id} onClick={() => router.push(`/pharmacy/orders/${o.id}`)}>
                  <TD>
                    <Ident>{o.number}</Ident>
                  </TD>
                  <TD>{o.supplier.name}</TD>
                  <TD>
                    <OrderStatus order={o} />
                  </TD>
                  <TD>
                    <DateTimeText iso={o.created_at} />
                    <Box sx={{ typography: "caption", color: "text.muted" }}>
                      <Person person={o.created_by} />
                    </Box>
                  </TD>
                  <TD align="right">
                    {o.ordered_value ? (
                      <MoneyText amount={o.ordered_value} />
                    ) : (
                      <Box component="span" sx={{ color: "text.muted", typography: "body2" }}>
                        Some costs unknown
                      </Box>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} noun="orders" />
        </Box>
      )}
    </>
  );
}
