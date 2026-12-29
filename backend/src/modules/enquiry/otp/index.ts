import { env } from "../../../config/env";
import { fakeProvider } from "./fake";
import { msg91Provider } from "./msg91";
import type { OtpProvider } from "./types";

export const PHONE_OTP_SETTING = "finder.phoneOtp";
export const PHONE_OTP_DAILY_LIMIT_SETTING = "finder.phoneOtpDailyLimit";

/** Null when codes can be sent; otherwise why not, in plain words. */
export function otpNotReadyReason(): string | null {
  if (env.OTP_PROVIDER === "fake") return null;
  return env.MSG91_AUTH_KEY && env.MSG91_WIDGET_ID ? null : "MSG91_AUTH_KEY and MSG91_WIDGET_ID are not set on the server.";
}

export function otpProvider(): OtpProvider | null {
  if (otpNotReadyReason()) return null;
  return env.OTP_PROVIDER === "fake" ? fakeProvider : msg91Provider;
}
