// Both are set on the MSG91 widget itself (docs/deploy/runbook.md, section 8), so they must match it.
export const OTP_LENGTH = 6;
/** The shortest the widget allows. */
export const OTP_EXPIRY_MIN = 15;

/** What the provider said about a code. "expired" also covers a code it no longer accepts for any other reason. */
export type OtpCheck = "ok" | "wrong" | "expired";

/** Sends one-time codes by SMS and checks them. The provider makes and keeps the codes; we never store one. */
export interface OtpProvider {
  /** Sends a code and returns the provider's reference for it. We keep which number each reference belongs to. */
  send(phoneE164: string): Promise<string>;
  verify(ref: string, code: string): Promise<OtpCheck>;
}

/** The provider could not do it. The message is for our logs only and never holds a number, a code or a key. */
export class OtpProviderError extends Error {
  constructor(
    message: string,
    /** True when it refused, so no SMS went out; false when we cannot tell (a timeout, a 5xx). */
    public readonly refused: boolean,
  ) {
    super(message);
    this.name = "OtpProviderError";
  }
}
