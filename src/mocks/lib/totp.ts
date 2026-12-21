/**
 * TOTP (RFC 6238: HMAC-SHA1, 30-second steps, 6 digits) for the mock's two-factor login,
 * so a real authenticator app works against it. WebCrypto only.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_MS = 30_000;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(s: string): Uint8Array<ArrayBuffer> {
  const clean = s.replace(/[\s=]/g, "").toUpperCase();
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** A new 160-bit secret, base32. */
export function newSecret(): string {
  const b = new Uint8Array(20);
  crypto.getRandomValues(b);
  return base32Encode(b);
}

async function hotp(secret: string, counter: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  const msg = new ArrayBuffer(8);
  const view = new DataView(msg);
  view.setUint32(0, Math.floor(counter / 2 ** 32));
  view.setUint32(4, counter >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const off = mac[mac.length - 1] & 0xf;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

/** The step `code` belongs to (one step either side allowed for clock drift), or null. */
export async function matchingStep(secret: string, code: string, now = Date.now()): Promise<number | null> {
  const step = Math.floor(now / STEP_MS);
  for (const s of [step - 1, step, step + 1]) if ((await hotp(secret, s)) === code) return s;
  return null;
}

/** For the demo console helper: the code an app would show now. */
export const currentCode = (secret: string) => hotp(secret, Math.floor(Date.now() / STEP_MS));

export function provisioningUri(secret: string, account: string, issuer: string) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * No QR encoder in the mock: a stand-in picture that says to type the key. The real
 * backend sends a scannable code.
 */
export function placeholderQrSvg(): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">',
    '<rect width="120" height="120" fill="#fff" stroke="#999" stroke-dasharray="4 3"/>',
    '<text x="60" y="52" font-family="sans-serif" font-size="10" text-anchor="middle" fill="#444">Demo API:</text>',
    '<text x="60" y="66" font-family="sans-serif" font-size="10" text-anchor="middle" fill="#444">no QR code,</text>',
    '<text x="60" y="80" font-family="sans-serif" font-size="10" text-anchor="middle" fill="#444">type the key</text>',
    "</svg>",
  ].join("");
}
