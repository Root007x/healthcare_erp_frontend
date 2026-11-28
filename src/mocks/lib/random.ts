/**
 * Deterministic randomness for the seed (same data on every reload of the same day), and
 * real randomness for ids, tokens and request ids created at runtime.
 */

export function seededRandom(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    chance: (p: number) => next() < p,
    /** A deterministic UUID v4-shaped id. */
    uuid: () => uuidFrom(() => Math.floor(next() * 16)),
  };
}

export type Rng = ReturnType<typeof seededRandom>;

function uuidFrom(hex: () => number): string {
  const h = Array.from({ length: 32 }, hex);
  h[12] = 4;
  h[16] = (h[16] & 0x3) | 0x8;
  const s = h.map((n) => n.toString(16)).join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return uuidFrom(() => Math.floor(Math.random() * 16));
}

export function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(arr);
  else for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}
