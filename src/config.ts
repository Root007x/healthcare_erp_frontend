/**
 * Browser-visible settings. Next inlines NEXT_PUBLIC_* at build time, so each one must be
 * referenced literally here.
 */
function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value === "") return fallback;
  return value === "true" || value === "1";
}

export const config = {
  apiBaseUrl: (process.env.NEXT_PUBLIC_API_BASE_URL || "/api/v1").replace(/\/$/, ""),
  hospitalName: process.env.NEXT_PUBLIC_HOSPITAL_NAME || "Hospital",
  /** Fallback until a response reports the zone (availability, schedule, report period). */
  hospitalTimeZone: process.env.NEXT_PUBLIC_HOSPITAL_TIMEZONE || "Asia/Dhaka",
  locale: process.env.NEXT_PUBLIC_LOCALE || "en-GB",
  /**
   * ISO 4217 code of the hospital's currency, for money shown before a response reports
   * its own `currency` (price previews, empty totals). Must match the backend's.
   */
  currency: process.env.NEXT_PUBLIC_CURRENCY || "BDT",
  bookingDaysAhead: Number(process.env.NEXT_PUBLIC_BOOKING_DAYS_AHEAD ?? 60) || 60,
  publicRegistration: bool(process.env.NEXT_PUBLIC_PUBLIC_REGISTRATION),
  refreshTokenStorage: (process.env.NEXT_PUBLIC_REFRESH_TOKEN_STORAGE === "memory"
    ? "memory"
    : "local") as "memory" | "local",
  mockApi: bool(process.env.NEXT_PUBLIC_MOCK_API),
} as const;
