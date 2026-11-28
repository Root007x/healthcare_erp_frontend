/**
 * The mock API's in-memory database.
 *
 * On first load it is seeded with a fictional hospital relative to the current hospital
 * day (Asia/Dhaka), see seed.ts. Handlers mutate it in place. Within a browser tab the
 * data survives reloads (sessionStorage) until the hospital day changes; call
 * `resetMockData()` (also exposed as `window.__mockApi.reset()`) to start over.
 */
import { clearSavedDb, flush, restoreAuth, restoreDb } from "./persist";
import { seed } from "./seed";
import { db, auth } from "./store";
import { today } from "./lib/time";

export { db, auth };
export type * from "./store";
export { DEMO_PASSWORD } from "./seed";

let initialised = false;

/** Loads this tab's saved data, or seeds today's. Safe to call more than once. */
export function initDb() {
  if (initialised && db.seededFor === today()) return;
  initialised = true;
  if (!restoreDb()) {
    seed();
    flush();
  }
  restoreAuth();
}

/** Throws away every change and seeds a fresh hospital. */
export function resetMockData() {
  clearSavedDb();
  seed();
  flush();
}
