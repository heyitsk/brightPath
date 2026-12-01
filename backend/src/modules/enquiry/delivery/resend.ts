import { env } from "../../../config/env";
import { getSetting } from "../../site/site.service";
import { alertEmail } from "./content";
import { failureFromResponse, http, PermanentDeliveryError, PROVIDER_TIMEOUT_MS, type DeliveryAdapter } from "./types";

// Counsellor alert email through Resend's HTTP API (one call, no SDK). The Idempotency-Key makes a
// retry after a timeout safe: Resend sends one email per key (keys are kept for 24 hours, longer
// than the whole retry schedule).

const RESEND_URL = "https://api.resend.com/emails";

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
    const to = await recipients();
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM || to.length === 0) throw new PermanentDeliveryError("Email is not set up.");
    const { subject, text, html } = alertEmail(enquiry);

    let res: Response;
    try {
      res = await http.fetch(RESEND_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          "content-type": "application/json",
          "idempotency-key": `enquiry-${enquiry.id}`,
        },
        body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text, html, tags: [{ name: "kind", value: "enquiry" }] }),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
    } catch (err) {
      throw new Error(`Resend could not be reached: ${(err as Error).message}`);
    }
    if (!res.ok) throw await failureFromResponse("Resend", res);
    const body = (await res.json().catch(() => ({}))) as { id?: string };
    return { externalRef: body.id ?? null };
  },
};
