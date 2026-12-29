import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../../config/env";

// Proof that a number was confirmed with a code: `<payload>.<signature>`, where the payload is
// {h: keyed hash of the number, v: when it was confirmed, in Unix seconds}. It lets the student's
// browser save the enquiry, and try again if that fails, without a new code. It works only for
// that number and only for a short time. "phone-proof:" keeps it apart from the unlock token,
// which is signed with the same secret.

export const PHONE_PROOF_TTL_SEC = 30 * 60;

const mac = (what: string, value: string) => createHmac("sha256", env.UNLOCK_TOKEN_SECRET).update(`${what}:${value}`).digest("base64url");

/** Stands for the number in Redis keys and proofs, so the number itself is in neither. */
export const phoneKey = (phoneE164: string) => mac("otp-phone", phoneE164).slice(0, 32);
/** Stands for a code already confirmed, so the same code sent again gets the same answer. */
export const codeKey = (phoneE164: string, code: string) => mac("otp-code", `${phoneE164}:${code}`);

export function signPhoneProof(phoneE164: string, now = new Date()): { proof: string; expiresAt: Date } {
  const v = Math.floor(now.getTime() / 1000);
  const payload = Buffer.from(JSON.stringify({ h: phoneKey(phoneE164), v })).toString("base64url");
  return { proof: `${payload}.${mac("phone-proof", payload)}`, expiresAt: new Date((v + PHONE_PROOF_TTL_SEC) * 1000) };
}

/** Which number (as its key) a proof is for, or null when it is malformed, forged or too old. */
export function readPhoneProof(proof: string | null | undefined, now = new Date()): { phoneKey: string; verifiedAt: Date } | null {
  if (!proof || proof.length > 500) return null;
  const [payload, sig, extra] = proof.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(mac("phone-proof", payload));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const { h, v } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { h: string; v: number };
  return (v + PHONE_PROOF_TTL_SEC) * 1000 > now.getTime() ? { phoneKey: h, verifiedAt: new Date(v * 1000) } : null;
}

/** When this number was confirmed, or null when the proof is not a good one for it. */
export function phoneVerifiedAt(proof: string | null | undefined, phoneE164: string, now = new Date()): Date | null {
  const p = readPhoneProof(proof, now);
  return p && p.phoneKey === phoneKey(phoneE164) ? p.verifiedAt : null;
}
