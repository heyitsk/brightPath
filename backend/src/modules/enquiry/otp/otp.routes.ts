import { Elysia, t } from "elysia";
import { clientIp } from "../../../lib/client-ip";
import { errorResponses } from "../../../lib/errors";
import { hashIp } from "../../../lib/hash";
import { CreateEnquiryBody } from "../enquiry.schemas";
import { sendCode, verifyCode } from "./otp.service";
import { COOLDOWN_SEC, MAX_TRIES, PER_IP_PER_DAY, PER_IP_PER_HOUR, PER_PHONE_PER_DAY, PER_PHONE_PER_HOUR } from "./otp.store";
import { PHONE_PROOF_TTL_SEC } from "./phone-proof";
import { OTP_EXPIRY_MIN, OTP_LENGTH } from "./types";

const { name, phone, consent, website } = CreateEnquiryBody.properties;

export const otpRoutes = new Elysia({ tags: ["Enquiries"] })
  .post("/enquiries/otp/send", ({ request, server, body }) => sendCode(body, hashIp(clientIp({ request, server }))), {
    body: t.Object({ name, phone, consent, website }),
    detail: {
      summary: "Send a code to the student's phone",
      description:
        "Step 1 of the College Finder's unlock form when `finder.phoneOtp` in `GET /site/config` is true. Checks the name, number and consent (same messages as `POST /enquiries`), then sends an SMS. Call it again to resend. " +
        `Limits: one SMS per number every ${COOLDOWN_SEC} seconds, ${PER_PHONE_PER_HOUR} an hour and ${PER_PHONE_PER_DAY} a day; ${PER_IP_PER_HOUR} an hour and ${PER_IP_PER_DAY} a day per visitor (429); and a daily limit for the whole site (503). ` +
        "Asked again within the wait it answers 200 with `sent: false` and sends nothing. 409 = codes are switched off: reload the page. 503 = no code could be sent. The 409, 429 and 503 messages can be shown to the student. Call it from the browser (D-236).",
    },
    response: {
      200: t.Object({
        sent: t.Boolean({ description: "False = no new SMS, because one was sent to this number a moment ago" }),
        resendAfterSec: t.Integer({ description: "Seconds until another code can be asked for" }),
        expiresInSec: t.Integer({ description: `How long a code works (${OTP_EXPIRY_MIN} minutes)` }),
      }),
      ...errorResponses(400, 409, 413, 422, 429, 503),
    },
  })
  .post("/enquiries/otp/verify", ({ body }) => verifyCode(body), {
    body: t.Object({ phone, code: t.String({ maxLength: 20, description: `The ${OTP_LENGTH}-digit code from the SMS` }) }),
    detail: {
      summary: "Check the code",
      description:
        `Step 2. The answer's \`phoneProof\` goes in the \`X-Phone-Proof\` header of \`POST /enquiries\`; it works for ${PHONE_PROOF_TTL_SEC / 60} minutes and only for this number. ` +
        `Sending the same right code again gives a proof again, so a lost answer is safe to retry. A wrong or old code is 422 on \`code\`; ${MAX_TRIES} tries per code, then a new one is needed. 503 = it could not be checked, try again.`,
    },
    response: { 200: t.Object({ phoneProof: t.String(), expiresAt: t.String({ format: "date-time" }) }), ...errorResponses(400, 413, 422, 429, 503) },
  });
