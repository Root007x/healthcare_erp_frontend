import { config } from "@/config";

/**
 * Money arrives and leaves as decimal strings with two places ("250.00").
 * Never add amounts in floating point: previews use integer cents (guide 6.8).
 */

export const MONEY_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

export function toCents(amount: string | null | undefined): bigint {
  if (!amount) return 0n;
  const trimmed = amount.trim();
  const negative = trimmed.startsWith("-");
  const [whole, frac = ""] = trimmed.replace(/^[-+]/, "").split(".");
  const cents = BigInt(whole || "0") * 100n + BigInt((frac + "00").slice(0, 2));
  return negative ? -cents : cents;
}

export function fromCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

/** Normalises user input like "250" or "250.5" to "250.00"; returns null if invalid. */
export function normaliseAmount(input: string): string | null {
  const v = input.trim().replace(/,/g, "");
  if (!MONEY_PATTERN.test(v)) return null;
  return fromCents(toCents(v));
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Formats with the response's `currency`; falls back to the configured one (config.currency). */
export function formatMoney(amount: string | null | undefined, currency: string = config.currency): string {
  if (amount === null || amount === undefined || amount === "") return "";
  let f = formatters.get(currency);
  if (!f) {
    try {
      f = new Intl.NumberFormat(config.locale, {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } catch {
      f = new Intl.NumberFormat(config.locale, { minimumFractionDigits: 2 });
    }
    formatters.set(currency, f);
  }
  // Let Intl lay out symbol, grouping and sign from a stand-in number whose integer part
  // is exact (amounts are at most 12 digits), then put the real cents in the fraction.
  const cents = toCents(amount);
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = Number(abs / 100n);
  const frac = (abs % 100n).toString().padStart(2, "0");
  const standIn = negative ? -(whole + 0.25) : whole + 0.25;
  return f
    .formatToParts(standIn)
    .map((p) => (p.type === "fraction" ? frac : p.value))
    .join("");
}
