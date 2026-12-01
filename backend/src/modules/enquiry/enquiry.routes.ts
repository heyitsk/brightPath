import { Elysia, t } from "elysia";
import { clientIp } from "../../lib/client-ip";
import { errorResponses } from "../../lib/errors";
import { hashIp } from "../../lib/hash";
import { rateLimit } from "../../plugins/rate-limit";
import { CreateEnquiryBody, EnquiryReceivedSchema } from "./enquiry.schemas";
import { createEnquiry } from "./enquiry.service";

// The public enquiry form ("Talk to a counsellor", the Finder's unlock form, the Contact page).
// Request bodies here are never logged (plan §7); names and phone numbers are redacted from logs.

/** Per visitor IP. Behind the website's server this needs the visitor's IP forwarded (D-236). */
export const ENQUIRIES_PER_IP_PER_HOUR = 5;

export const enquiryRoutes = new Elysia({ tags: ["Enquiries"] })
  .use(rateLimit({ name: "enquiry", limit: ENQUIRIES_PER_IP_PER_HOUR, windowSec: 3600 }))
  .post(
    "/enquiries",
    async ({ request, server, body, headers, set }) => {
      const { created, body: out } = await createEnquiry(body, {
        ipHash: hashIp(clientIp({ request, server })),
        userAgent: request.headers.get("user-agent"),
        idempotencyKey: headers["idempotency-key"] ?? null,
      });
      set.status = created ? 201 : 200;
      return out;
    },
    {
      body: CreateEnquiryBody,
      headers: t.Object({
        "idempotency-key": t.Optional(
          t.String({ minLength: 8, maxLength: 100, pattern: "^[A-Za-z0-9_-]+$", description: "A random id made once per form (e.g. `crypto.randomUUID()`) and sent again on every retry of that form, so a double-click or a retry stores one enquiry" }),
        ),
      }),
      detail: {
        summary: "Send an enquiry",
        description:
          "Saves a student's request for a counsellor to call, then alerts counsellors by email and adds a row to the enquiry Google Sheet in the background. " +
          "**201** = a new enquiry; **200** = we already had it (same `Idempotency-Key`, the same phone within 10 minutes, or more than 3 from that phone in a day). Show the same \"received\" message for both. " +
          "Every problem with the form comes back at once in `error.fields` (422), e.g. `phone`: \"Enter a 10-digit Indian mobile number, such as 98765 43210.\" and `consent`: \"Tick this box so we're allowed to call you.\" " +
          "The rank is worked out on the server from `context.score` and `context.category`; never send a rank. " +
          `Limited to ${ENQUIRIES_PER_IP_PER_HOUR} per hour per visitor (429). Send the form from the browser, or from the website's server with the visitor's IP forwarded (D-236). ` +
          "The response's `unlockToken` unlocks every College Finder result.",
      },
      response: {
        200: t.Object(EnquiryReceivedSchema.properties, { description: "We already had this enquiry" }),
        201: EnquiryReceivedSchema,
        ...errorResponses(400, 413, 422, 429),
      },
    },
  );
