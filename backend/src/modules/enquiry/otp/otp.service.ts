import { AppError } from "../../../lib/errors";
import { logger } from "../../../lib/logger";
import { getSetting } from "../../site/site.service";
import { checkForm } from "../enquiry.form";
import { normaliseIndianMobile } from "../phone";
import { otpNotReadyReason, otpProvider, PHONE_OTP_DAILY_LIMIT_SETTING, PHONE_OTP_SETTING } from ".";
import { COOLDOWN_SEC, countTry, endWait, markDone, MAX_TRIES, openCode, refundSend, reserveSend, unavailable, withPhoneLock, type SendLimit } from "./otp.store";
import { codeKey, phoneKey, signPhoneProof } from "./phone-proof";
import { OTP_EXPIRY_MIN, OTP_LENGTH, OtpProviderError } from "./types";

// Phone codes for the College Finder's unlock form (D-300): send a code, check it, hand back a
// proof that POST /enquiries accepts. Numbers and codes are never logged.

/** The switch, whether it is in force, and why not. In force = switched on AND the SMS provider is set up. */
export async function phoneOtpState() {
  const switchedOn = await getSetting<boolean>(PHONE_OTP_SETTING);
  const reason = otpNotReadyReason();
  return { switchedOn, inForce: switchedOn && reason === null, reason };
}

/** At startup: say loudly when the switch is on but codes cannot be sent. */
export async function reportPhoneOtp() {
  const { switchedOn, inForce, reason } = await phoneOtpState();
  if (switchedOn && !inForce) logger.error({ reason }, "finder.phoneOtp is on but phone codes cannot be sent: the College Finder unlocks WITHOUT a code");
  else if (inForce) logger.info("phone codes are in force for the College Finder");
}

const later = (sec: number) => (sec < 90 * 60 ? `in about ${Math.max(1, Math.ceil(sec / 60))} minutes` : `in about ${Math.ceil(sec / 3600)} hours`);

function limitError(limit: SendLimit, waitSec: number) {
  if (limit === "site") {
    logger.error("the daily limit of phone codes (finder.phoneOtpDailyLimit) is used up; no more are sent today");
    return new AppError(503, "SERVICE_UNAVAILABLE", "We cannot send more codes today. Please call us, or try again tomorrow.", undefined, { "retry-after": String(waitSec) });
  }
  const what = limit === "phone" ? "Too many codes were sent to this number." : "Too many codes were asked for from your connection.";
  return new AppError(429, "RATE_LIMITED", `${what} Try again ${later(waitSec)}, or call us.`, undefined, { "retry-after": String(waitSec) });
}

export interface CodeSent {
  /** False = no new SMS: one went to this number less than a minute ago. */
  sent: boolean;
  resendAfterSec: number;
  expiresInSec: number;
}
const answer = (sent: boolean, resendAfterSec: number): CodeSent => ({ sent, resendAfterSec, expiresInSec: OTP_EXPIRY_MIN * 60 });

export async function sendCode(body: { name: string; phone: string; consent: boolean; website?: string }, ipHash: string | null): Promise<CodeSent> {
  const form = checkForm(body, { city: false });
  if (body.website?.trim()) {
    logger.info("phone code honeypot filled; nothing sent");
    return answer(true, COOLDOWN_SEC); // looks ordinary, so a bot learns nothing
  }

  const { switchedOn, reason } = await phoneOtpState();
  const provider = otpProvider();
  if (!switchedOn || !provider) {
    if (switchedOn) logger.error({ reason }, "a phone code was asked for but cannot be sent");
    throw AppError.conflict("Phone codes are switched off. Please reload the page and try again.");
  }

  const phone = phoneKey(form.phone);
  const slot = await reserveSend(phone, ipHash ?? "unknown", await getSetting<number>(PHONE_OTP_DAILY_LIMIT_SETTING));
  // A second click, or a retry after a lost answer: the code is already on its way.
  if (slot.result === "cooldown") return answer(false, slot.waitSec);
  if (slot.result !== "ok") throw limitError(slot.result, slot.waitSec);

  let ref: string;
  try {
    ref = await provider.send(form.phone);
  } catch (err) {
    const refused = err instanceof OtpProviderError && err.refused;
    logger.error({ err: err instanceof OtpProviderError ? err.message : (err as Error).name, refused }, "phone code not sent");
    // Refused: nothing went out, so it does not count. Otherwise an SMS may still arrive, so it counts; its code cannot be checked, so the student may ask again at once.
    await (refused ? refundSend(phone) : endWait(phone));
    throw new AppError(503, "SERVICE_UNAVAILABLE", "We could not send the code. Please try again shortly, or call us.", undefined, { "retry-after": "60" });
  }
  await openCode(phone, ref);
  logger.info("phone code sent");
  return answer(true, COOLDOWN_SEC);
}

const codeError = (message: string) => AppError.invalid(message, [{ path: "code", message }]);
const RUN_OUT = "This code no longer works. Ask for a new one.";
const TOO_MANY = "Too many wrong codes. Ask for a new one.";

/** Not tied to the switch, so a student who already has a code can finish after it is turned off. */
export async function verifyCode(body: { phone: string; code: string }): Promise<{ phoneProof: string; expiresAt: string }> {
  const e164 = normaliseIndianMobile(body.phone);
  if (!e164) throw AppError.invalid("Please fix 1 thing below.", [{ path: "phone", message: "Enter a 10-digit Indian mobile number, such as 98765 43210." }]);
  const code = body.code.replace(/\s/g, "");
  if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code)) throw codeError(`Enter the ${OTP_LENGTH}-digit code from the SMS.`);
  const provider = otpProvider();
  if (!provider) throw unavailable();

  const phone = phoneKey(e164);
  const proof = () => {
    const { proof: phoneProof, expiresAt } = signPhoneProof(e164);
    return { phoneProof, expiresAt: expiresAt.toISOString() };
  };

  return withPhoneLock(phone, async () => {
    const { tries, ref, done } = await countTry(phone);
    if (tries === null) throw codeError(RUN_OUT);
    if (tries > MAX_TRIES) throw codeError(TOO_MANY);
    const left = MAX_TRIES - tries;
    const wrong = () => codeError(left === 0 ? TOO_MANY : `That code is not right. You have ${left} ${left === 1 ? "try" : "tries"} left.`);

    // Already confirmed: the provider would refuse the code a second time, so answer from our own record.
    if (done) {
      if (done === codeKey(e164, code)) return proof();
      throw wrong();
    }

    if (!ref) throw codeError(RUN_OUT);
    let result: Awaited<ReturnType<typeof provider.verify>>;
    try {
      result = await provider.verify(ref, code);
    } catch (err) {
      logger.error({ err: err instanceof OtpProviderError ? err.message : (err as Error).name }, "phone code could not be checked");
      throw new AppError(503, "SERVICE_UNAVAILABLE", "We could not check the code. Wait a moment and try again.", undefined, { "retry-after": "10" });
    }
    if (result === "wrong") throw wrong();
    if (result === "expired") throw codeError(RUN_OUT);
    await markDone(phone, codeKey(e164, code)).catch(() => {}); // logged there; the student still gets the proof
    return proof();
  });
}
