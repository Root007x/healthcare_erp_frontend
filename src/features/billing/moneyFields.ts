import { z } from "zod";
import type { PaymentMethod } from "@/api/types";
import { options, paymentMethodLabel } from "@/lib/labels";
import { fromCents, normaliseAmount, toCents } from "@/lib/money";

export const PAYMENT_METHODS = options(paymentMethodLabel);
export const METHOD_VALUES = Object.keys(paymentMethodLabel) as [PaymentMethod, ...PaymentMethod[]];

/** Validates a money string the way the API does (guide 6.8, 8). */
export function moneyField(opts: { positive?: boolean; required?: boolean } = {}) {
  return z
    .string()
    .trim()
    .refine((v) => (!opts.required && v === "") || normaliseAmount(v) !== null, {
      message: "Enter an amount like 250 or 250.50 (at most 2 decimals and 12 digits).",
    })
    .refine((v) => !opts.positive || v === "" || toCents(normaliseAmount(v) ?? "0") > 0n, {
      message: "The amount must be more than zero.",
    });
}

/** A typed amount as a normalised string, or null while it isn't a valid amount above zero. */
export function positiveAmount(input: string | null | undefined): string | null {
  const n = normaliseAmount(input ?? "");
  return n && toCents(n) > 0n ? n : null;
}

/** Change to hand back for cash, or null when nothing is owed back (or the inputs aren't amounts yet). */
export function changeDue(amount: string | null | undefined, handedOver: string | null | undefined): string | null {
  const a = normaliseAmount(amount ?? "");
  const h = normaliseAmount(handedOver ?? "");
  if (!a || !h) return null;
  const diff = toCents(h) - toCents(a);
  return diff >= 0n ? fromCents(diff) : null;
}
