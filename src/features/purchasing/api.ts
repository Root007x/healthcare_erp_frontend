"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { fetchAllPages } from "@/api/paging";
import type { Page, PurchaseOrder, PurchaseOrderStatus, PurchaseOrderSummary, Supplier } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";

/**
 * Suppliers and purchase orders (guide 3.10). Read by whoever writes or approves orders,
 * and by the pharmacy. A delivery also changes stock: callers invalidate the pharmacy's
 * keys too.
 */
export const PURCHASING_READERS = ["purchasing:order", "purchasing:approve", "pharmacy:read"];

export const purchasingKeys = {
  all: ["purchasing"] as const,
  suppliers: (f: SupplierFilters) => ["purchasing", "suppliers", f] as const,
  activeSuppliers: ["purchasing", "suppliers", "active"] as const,
  supplier: (id: string) => ["purchasing", "supplier", id] as const,
  orders: (f: OrderFilters) => ["purchasing", "orders", f] as const,
  order: (id: string) => ["purchasing", "order", id] as const,
};

export interface SupplierFilters {
  search: string;
  includeInactive: boolean;
  offset: number;
  limit: number;
}

export function useSuppliers(f: SupplierFilters) {
  const { canAny } = useAuth();
  return useQuery({
    queryKey: purchasingKeys.suppliers(f),
    queryFn: ({ signal }) =>
      api.get<Page<Supplier>>(
        "/suppliers",
        { search: f.search || undefined, include_inactive: f.includeInactive || undefined, offset: f.offset, limit: f.limit },
        signal,
      ),
    enabled: canAny(...PURCHASING_READERS),
    placeholderData: (prev) => prev,
  });
}

/** Every active supplier, for the order form's picker. */
export function useActiveSuppliers() {
  return useQuery({
    queryKey: purchasingKeys.activeSuppliers,
    queryFn: ({ signal }) => fetchAllPages<Supplier>("/suppliers", {}, signal),
  });
}

export interface OrderFilters {
  status?: PurchaseOrderStatus | "";
  supplier_id?: string;
  outstanding_only?: boolean;
  created_from?: string;
  created_to?: string;
  offset: number;
  limit: number;
}

export function useOrders(f: OrderFilters, opts: { enabled?: boolean } = {}) {
  const { canAny } = useAuth();
  return useQuery({
    queryKey: purchasingKeys.orders(f),
    queryFn: ({ signal }) =>
      api.get<Page<PurchaseOrderSummary>>(
        "/purchase-orders",
        {
          status: f.status || undefined,
          supplier_id: f.supplier_id || undefined,
          outstanding_only: f.outstanding_only || undefined,
          created_from: f.created_from || undefined,
          created_to: f.created_to || undefined,
          offset: f.offset,
          limit: f.limit,
        },
        signal,
      ),
    enabled: canAny(...PURCHASING_READERS) && (opts.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}

export function fetchOrder(id: string, signal?: AbortSignal) {
  return api.get<PurchaseOrder>(`/purchase-orders/${id}`, undefined, signal);
}

export function useOrder(id: string | undefined) {
  return useQuery({
    queryKey: purchasingKeys.order(id ?? ""),
    queryFn: ({ signal }) => fetchOrder(id!, signal),
    enabled: !!id,
  });
}

export interface OrderDraft {
  supplier_id: string;
  note: string | null;
  lines: { medicine_id: string; quantity: number; unit_cost: string | null }[];
}

export interface DeliveryInput {
  challan_number: string;
  note: string | null;
  lines: { order_line_id: string; batch_number: string; expiry_date: string; quantity: number; unit_cost?: string }[];
}

export function invalidatePurchasing(qc: QueryClient, order?: PurchaseOrder) {
  if (order) qc.setQueryData(purchasingKeys.order(order.id), order);
  void qc.invalidateQueries({ queryKey: purchasingKeys.all });
}
