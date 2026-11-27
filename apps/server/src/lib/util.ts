import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** Letters that are hard to misread when typed from another screen (no vowels, no 0/O, 1/I). */
export const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";

/** Uniform random string over `alphabet` (rejection sampling, no modulo bias). */
export function randomString(length: number, alphabet = BASE62): string {
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b >= limit) continue;
      out += alphabet[b % alphabet.length];
      if (out.length === length) break;
    }
  }
  return out;
}

export const newId = (prefix: string) => `${prefix}_${randomString(16)}`;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** RFC 7636 S256: BASE64URL(SHA256(verifier)) */
export const pkceS256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const nowIso = () => new Date().toISOString();
export const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();
export const isPast = (iso: string) => Date.parse(iso) <= Date.now();
