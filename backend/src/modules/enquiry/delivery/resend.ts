import { env } from "../../../config/env";
import { getSetting } from "../../site/site.service";
import { alertEmail } from "./content";
import { failureFromResponse, http, PermanentDeliveryError, PROVIDER_TIMEOUT_MS, type DeliveryAdapter } from "./types";

// Email through Resend's HTTP API (one call, no SDK). Used by the enquiry alert (below) and by the
// news alerts (Phase 6d). The Idempotency-Key makes a retry after a timeout safe: Resend sends one
// email per key (keys are kept for 24 hours, longer than any retry schedule here).

const RESEND_URL = "https://api.resend.com/emails";

export interface EmailMessage {
  to: string[];
  subject: string;
  text: string;
  html: string;
  /** Same key = the same email; Resend will not send it twice. */
  idempotencyKey: string;
  /** For filtering in Resend's dashboard, e.g. "enquiry", "news-alert". */
  kind: string;
}

/** Null when Resend can send; otherwise why not. Recipients are checked by the caller. */
export function resendNotReadyReason(): string | null {
  if (!env.RESEND_API_KEY) return "RESEND_API_KEY is not set on the server.";
  if (!env.EMAIL_FROM) return "EMAIL_FROM is not set on the server.";
  return null;
}

/** Send one email. Throws a PermanentDeliveryError for a refusal retrying cannot fix, an Error otherwise. */
export async function sendViaResend(msg: EmailMessage): Promise<{ id: string | null }> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || msg.to.length === 0) throw new PermanentDeliveryError("Email is not set up.");
  let res: Response;
  try {
    res = await http.fetch(RESEND_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
        "idempotency-key": msg.idempotencyKey,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html, tags: [{ name: "kind", value: msg.kind }] }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`Resend could not be reached: ${(err as Error).message}`);
  }
  if (!res.ok) throw await failureFromResponse("Resend", res);
  const body = (await res.json().catch(() => ({}))) as { id?: string };
  return { id: body.id ?? null };
}

async function recipients(): Promise<string[]> {
  return (await getSetting<string[]>("enquiry.alertEmails")) ?? [];
}

export const resendAdapter: DeliveryAdapter = {
  channel: "EMAIL",

  async notReadyReason() {
    if (!env.RESEND_API_KEY) return "RESEND_API_KEY is not set on the server.";
    if ((await recipients()).length === 0) return "No counsellor email addresses yet: an admin adds them in the setting enquiry.alertEmails.";
    return null;
  },

  async send(enquiry) {
    const { subject, text, html } = alertEmail(enquiry);
    const { id } = await sendViaResend({ to: await recipients(), subject, text, html, idempotencyKey: `enquiry-${enquiry.id}`, kind: "enquiry" });
    return { externalRef: id };
  },
};
