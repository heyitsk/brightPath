import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env";

// The College Finder shows a few results per group for free; the rest unlock once a student has
// sent an enquiry (D-013). The unlock is a stateless signed token: `<payload>.<signature>`, both
// base64url, where the payload is {e: enquiryId, x: expiry in Unix seconds}. Nothing is stored, so
// the Finder can check it without a database read. Rotating UNLOCK_TOKEN_SECRET ends every token.

export const UNLOCK_TOKEN_TTL_DAYS = 30;

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");
const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(`unlock:${payload}`).digest();

/**
 * Token for one enquiry. The expiry is fixed by when the enquiry was received, so the same enquiry
 * always gets the same token (a double-click or a retry returns an identical answer).
 */
export function signUnlockToken(enquiryId: string, receivedAt: Date, secret = env.UNLOCK_TOKEN_SECRET) {
  const expiresAt = new Date(receivedAt.getTime() + UNLOCK_TOKEN_TTL_DAYS * 86_400_000);
  const payload = b64(JSON.stringify({ e: enquiryId, x: Math.floor(expiresAt.getTime() / 1000) }));
  return { token: `${payload}.${b64(sign(payload, secret))}`, expiresAt };
}

/** The enquiry a token belongs to, or null when it is malformed, forged or expired. */
export function verifyUnlockToken(token: string | null | undefined, now = new Date(), secret = env.UNLOCK_TOKEN_SECRET): { enquiryId: string; expiresAt: Date } | null {
  if (!token || token.length > 500) return null;
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;

  const expected = sign(payload, secret);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { e?: unknown; x?: unknown };
    if (typeof data.e !== "string" || typeof data.x !== "number") return null;
    const expiresAt = new Date(data.x * 1000);
    if (expiresAt.getTime() <= now.getTime()) return null;
    return { enquiryId: data.e, expiresAt };
  } catch {
    return null;
  }
}
