import type { Money } from "@/api/types";

/** Money is kept as decimal strings on the wire; arithmetic happens in integer paisa. */

export function cents(m: Money | null | undefined): number {
  if (m === null || m === undefined || m === "") return 0;
  const neg = m.trim().startsWith("-");
  const [whole, frac = ""] = m.trim().replace(/^[-+]/, "").split(".");
  const c = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return neg ? -c : c;
}

export function money(c: number): Money {
  const neg = c < 0;
  const abs = Math.abs(Math.round(c));
  const s = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  return neg ? `-${s}` : s;
}

/** A money string a client sent: ≥ 0 (or > 0), at most two decimals and 12 digits. */
export function isMoneyInput(v: unknown): v is string {
  if (typeof v === "number") return isMoneyInput(String(v));
  return typeof v === "string" && /^\d{1,10}(\.\d{1,2})?$/.test(v.trim());
}

export const MAX_MONEY_CENTS = 999_999_999_999;

export function sumCents<T>(rows: T[], pick: (row: T) => Money | number): number {
  return rows.reduce((acc, r) => {
    const v = pick(r);
    return acc + (typeof v === "number" ? v : cents(v));
  }, 0);
}
