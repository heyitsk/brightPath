import { OtpProviderError, type OtpCheck, type OtpProvider } from "./types";

// Stands in for MSG91 in tests and local development (OTP_PROVIDER=fake). It sends nothing; the
// code is always 123456. config/env.ts refuses to start with it in production.

export const FAKE_CODE = "123456";

export const fakeOtp = {
  /** Every number a code was "sent" to, in order. */
  sent: [] as string[],
  /** How often a code was checked. */
  checks: 0,
  /** Non-null = the next calls fail like this. */
  fail: null as OtpProviderError | null,
  /** The code has run out at the provider. */
  expired: false,
  /** References of codes not used yet. */
  waiting: new Set<string>(),
  reset() {
    Object.assign(fakeOtp, { sent: [], checks: 0, fail: null, expired: false, waiting: new Set<string>() });
  },
};

export const fakeProvider: OtpProvider = {
  async send(phone) {
    if (fakeOtp.fail) throw fakeOtp.fail;
    fakeOtp.sent.push(phone);
    const ref = `fake-${fakeOtp.sent.length}`;
    fakeOtp.waiting.add(ref);
    return ref;
  },
  async verify(ref, code): Promise<OtpCheck> {
    fakeOtp.checks++;
    if (fakeOtp.fail) throw fakeOtp.fail;
    if (fakeOtp.expired || !fakeOtp.waiting.has(ref)) return "expired";
    if (code !== FAKE_CODE) return "wrong";
    fakeOtp.waiting.delete(ref); // like MSG91: a code works once
    return "ok";
  },
};
