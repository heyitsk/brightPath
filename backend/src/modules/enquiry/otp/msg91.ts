import { env } from "../../../config/env";
import { http } from "../delivery/types";
import { OtpProviderError, type OtpCheck, type OtpProvider } from "./types";

// MSG91's OTP Widget, called from our server only (docs.msg91.com/otp-widget). The student's browser
// never talks to MSG91, so our own limits decide when an SMS is sent. The widget holds the message
// text, the code length and the expiry; its settings are listed in docs/deploy/runbook.md, section 8.
// The account's auth key is used, not a widget token: MSG91 advises against tokens for server calls,
// because it limits a token per IP address and would block our server.
// "Retry" is not used: the widget caps it on its own count. A new "send" does the same job.

const BASE = "https://api.msg91.com/api/v5/widget";
const TIMEOUT_MS = 10_000;

interface Answer {
  ok: boolean;
  message: string;
  code: number | null;
}

/** MSG91 answers 200 even when it refuses, so `type` decides, not the status. */
async function ask(path: string, body: Record<string, string>): Promise<Answer> {
  if (!env.MSG91_AUTH_KEY || !env.MSG91_WIDGET_ID) throw new OtpProviderError("MSG91 is not set up", true);
  let res: Response;
  try {
    res = await http.fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { authkey: env.MSG91_AUTH_KEY, "content-type": "application/json" },
      body: JSON.stringify({ widgetId: env.MSG91_WIDGET_ID, ...body }),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new OtpProviderError(`MSG91 could not be reached (${(err as Error).name})`, false);
  }
  const data = (await res.json().catch(() => null)) as { type?: unknown; message?: unknown; code?: unknown; error?: unknown } | null;
  const said = typeof data?.message === "string" ? data.message : typeof data?.error === "string" ? data.error : "";
  if (!res.ok) throw new OtpProviderError(`MSG91 answered ${res.status}: ${forLog(said)}`, res.status < 500 && res.status !== 408);
  if (data?.type === "success") return { ok: true, message: said, code: null };
  if (data?.type === "error") return { ok: false, message: said, code: Number(data.code) || null };
  throw new OtpProviderError("MSG91 gave an answer we do not understand", false);
}

const forLog = (message: string) => message.replace(/\d{4,}/g, "#").slice(0, 200);

export const msg91Provider: OtpProvider = {
  async send(phone) {
    const { ok, message } = await ask("/sendOtp", { identifier: phone.replace(/^\+/, "") });
    if (!ok) throw new OtpProviderError(`MSG91 refused to send: ${forLog(message)}`, true);
    // The message is the request id. Anything else (e.g. an access token, when "Invisible OTP" was left on) is not a code to check.
    if (!/^[A-Za-z0-9_-]{8,200}$/.test(message)) throw new OtpProviderError("MSG91 said it sent a code but gave no request id", false);
    return message;
  },

  async verify(ref, code): Promise<OtpCheck> {
    const { ok, message, code: reason } = await ask("/verifyOtp", { reqId: ref, otp: code });
    // The success message is a signed token for browsers to pass to a server. We asked MSG91 ourselves,
    // about a request id we stored for this number, so there is nothing left for it to prove.
    if (ok) return "ok";
    if (reason === 705) return "wrong"; // "invalid otp"
    // 704 "verification limit exceeded" and 703 "otp already verified" are documented; the wording for an expired code is not.
    if (reason === 704 || reason === 703 || /expired|already verif/i.test(message)) return "expired";
    throw new OtpProviderError(`MSG91 could not check a code: ${reason ?? ""} ${forLog(message)}`, true);
  },
};
