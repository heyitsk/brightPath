import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { env } from "../src/config/env";
import { invalidate } from "../src/lib/cache";
import { logger } from "../src/lib/logger";
import { prisma } from "../src/lib/prisma";
import { redis } from "../src/lib/redis";
import { alertEmail, sheetRow, SHEET_HEADER } from "../src/modules/enquiry/delivery/content";
import { http } from "../src/modules/enquiry/delivery/types";
import { closeEnquiryQueue, enquiryQueue } from "../src/modules/enquiry/enquiry.queue";
import { otpNotReadyReason } from "../src/modules/enquiry/otp";
import { FAKE_CODE, fakeOtp } from "../src/modules/enquiry/otp/fake";
import { msg91Provider } from "../src/modules/enquiry/otp/msg91";
import { MAX_TRIES, otpRedis, PER_IP_PER_HOUR, PER_PHONE_PER_DAY, PER_PHONE_PER_HOUR } from "../src/modules/enquiry/otp/otp.store";
import { PHONE_PROOF_TTL_SEC, phoneKey, phoneVerifiedAt, readPhoneProof, signPhoneProof } from "../src/modules/enquiry/otp/phone-proof";
import { OtpProviderError } from "../src/modules/enquiry/otp/types";
import { signUnlockToken, verifyUnlockToken } from "../src/modules/enquiry/unlock-token";
import { cleanup, createStaff, loginAs } from "./admin-helpers";
import { call } from "./helpers";

const savedEnv = { ...env };
const realEval = otpRedis.eval;
const realFetch = http.fetch;
const emails: string[] = [];
const KEYS = ["finder.phoneOtp", "finder.phoneOtpDailyLimit"];

async function setting(key: string, value: unknown) {
  await prisma.siteSetting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
  await invalidate("site");
}
async function clearCounters() {
  const keys = await redis.keys("otp:*");
  if (keys.length) await redis.del(...keys);
}
async function wipe() {
  await prisma.enquiry.deleteMany();
  await prisma.siteSetting.deleteMany({ where: { key: { in: KEYS } } });
  await invalidate("site");
  await clearCounters();
  fakeOtp.reset();
}
beforeEach(async () => {
  await wipe();
  env.OTP_PROVIDER = "fake";
  await setting("finder.phoneOtp", true);
});
afterEach(() => {
  Object.assign(env, savedEnv);
  otpRedis.eval = realEval;
  http.fetch = realFetch;
});
afterAll(async () => {
  await wipe();
  await enquiryQueue().obliterate({ force: true });
  await closeEnquiryQueue();
  await cleanup(emails);
});

let seq = 0;
const newPhone = () => `8${String(Date.now() % 1e6).padStart(6, "0")}${String(seq++ % 1000).padStart(3, "0")}`;
const person = (phone: string) => ({ name: "Asha Verma", phone, consent: true });
const post = (path: string, json: unknown, headers: Record<string, string> = {}) => call(path, { method: "POST", json, headers });
const sendCode = (phone: string, over: Record<string, unknown> = {}) => post("/enquiries/otp/send", { ...person(phone), ...over });
const verify = (phone: string, code = FAKE_CODE) => post("/enquiries/otp/verify", { phone, code });
const enquire = (phone: string, over: Record<string, unknown> = {}, headers: Record<string, string> = {}) => post("/enquiries", { ...person(phone), source: "FINDER_UNLOCK", ...over }, headers);
const b = (r: { body: unknown }) => r.body as any;
const waitOver = (phone: string) => redis.del(`otp:wait:${phoneKey(`+91${phone}`)}`);
async function proofFor(phone: string) {
  expect((await sendCode(phone)).status).toBe(200);
  const v = await verify(phone);
  expect(v.status).toBe(200);
  return { "x-phone-proof": b(v).phoneProof as string };
}
const row = (id: string) => prisma.enquiry.findUniqueOrThrow({ where: { id } });

describe("switched off", () => {
  beforeEach(() => setting("finder.phoneOtp", false));

  test("the unlock form works as before: a token, no code, and the city is needed", async () => {
    expect(b(await call("/site/config")).finder.phoneOtp).toBe(false);
    const ok = await enquire(newPhone(), { city: "Pune" });
    expect(ok.status).toBe(201);
    expect(verifyUnlockToken(b(ok).unlockToken)?.enquiryId).toBe(b(ok).enquiryId);
    expect((await row(b(ok).enquiryId)).phoneVerifiedAt).toBeNull();
    const noCity = await enquire(newPhone());
    expect(noCity.status).toBe(422);
    expect(b(noCity).error.fields.map((f: any) => f.path)).toEqual(["city"]);
    expect(b(await enquire(newPhone(), { city: "Pune", website: "x" })).unlockToken).toBeString();
  });

  test("no code can be asked for", async () => {
    const r = await sendCode(newPhone());
    expect(r.status).toBe(409);
    expect(fakeOtp.sent).toEqual([]);
  });

  test("a student who confirmed just before it was switched off can still finish, without a city", async () => {
    await setting("finder.phoneOtp", true);
    const phone = newPhone();
    await sendCode(phone);
    await setting("finder.phoneOtp", false);
    const v = await verify(phone);
    const r = await enquire(phone, {}, { "x-phone-proof": b(v).phoneProof });
    expect(r.status).toBe(201);
    expect(b(r).unlockToken).toBeString();
  });
});

describe("switched on without the MSG91 keys", () => {
  beforeEach(() => {
    env.OTP_PROVIDER = "msg91";
    env.MSG91_AUTH_KEY = null;
    env.MSG91_WIDGET_ID = null;
  });

  test("codes are not in force, so the form keeps working, and staff can see why", async () => {
    await invalidate("site");
    expect(b(await call("/site/config")).finder.phoneOtp).toBe(false);
    expect(b(await enquire(newPhone(), { city: "Pune" })).unlockToken).toBeString();
    expect((await sendCode(newPhone())).status).toBe(409);
    const { email } = await createStaff("COUNSELLOR");
    emails.push(email);
    const stats = b(await call("/admin/enquiries/stats", { headers: await loginAs(email) }));
    expect(stats.phoneOtp).toEqual({ switchedOn: true, inForce: false, reason: otpNotReadyReason() });
  });

  test("an admin cannot turn it on until the keys are there", async () => {
    await setting("finder.phoneOtp", false);
    const { email } = await createStaff("ADMIN");
    emails.push(email);
    const h = await loginAs(email);
    const put = (value: boolean) => call("/admin/settings/finder.phoneOtp", { method: "PUT", headers: h, json: { value } });
    const no = await put(true);
    expect(no.status).toBe(422);
    expect(b(no).error.fields[0].message).toBe("Phone codes cannot be turned on yet: MSG91_AUTH_KEY and MSG91_WIDGET_ID are not set on the server.");
    expect((await put(false)).status).toBe(200);
    env.MSG91_AUTH_KEY = "key";
    env.MSG91_WIDGET_ID = "widget";
    expect((await put(true)).status).toBe(200);
    expect(b(await call("/site/config")).finder.phoneOtp).toBe(true);
  });
});

describe("the whole flow", () => {
  test("send, verify, save: nothing is stored before the code is right, then the enquiry is marked confirmed", async () => {
    expect(b(await call("/site/config")).finder.phoneOtp).toBe(true);
    const phone = newPhone();
    const sent = await sendCode(`+91 ${phone}`);
    expect(b(sent)).toEqual({ sent: true, resendAfterSec: 60, expiresInSec: 900 });
    expect(fakeOtp.sent).toEqual([`+91${phone}`]);
    const v = await verify(phone, "123 456");
    expect(v.status).toBe(200);
    expect(await prisma.enquiry.count()).toBe(0);

    const r = await enquire(phone, {}, { "x-phone-proof": b(v).phoneProof });
    expect(r.status).toBe(201);
    expect(verifyUnlockToken(b(r).unlockToken)?.enquiryId).toBe(b(r).enquiryId);
    const saved = await row(b(r).enquiryId);
    expect(saved).toMatchObject({ phoneE164: `+91${phone}`, city: null, source: "FINDER_UNLOCK" });
    expect(Date.now() - saved.phoneVerifiedAt!.getTime()).toBeLessThan(5000);
  });

  test("name, number, consent and the honeypot are checked before any SMS", async () => {
    const bad = await sendCode("12345", { name: "A", consent: false });
    expect(bad.status).toBe(422);
    expect(b(bad).error.fields).toEqual([
      { path: "name", message: "Enter your name (2 to 80 characters)." },
      { path: "phone", message: "Enter a 10-digit Indian mobile number, such as 98765 43210." },
      { path: "consent", message: "Tick this box so we're allowed to call you." },
    ]);
    const bot = await sendCode(newPhone(), { website: "http://spam.example" });
    expect(b(bot)).toEqual({ sent: true, resendAfterSec: 60, expiresInSec: 900 });
    expect(fakeOtp.sent).toEqual([]);
  });

  test("the call-back form on the Finder page needs no code", async () => {
    const r = await enquire(newPhone(), { source: "FINDER", city: "Pune" });
    expect(r.status).toBe(201);
    expect(b(r).unlockToken).toBeNull();
  });

  test("other forms need no code; they are saved but do not unlock", async () => {
    const r = await enquire(newPhone(), { source: "HOME", city: "Pune" });
    expect(r.status).toBe(201);
    expect(b(r)).toMatchObject({ unlockToken: null, unlockExpiresAt: null });
    expect(b(await enquire(newPhone(), { source: "HOME" })).error.fields[0].path).toBe("city");
  });
});

describe("codes", () => {
  test("a wrong code says how many tries are left; after the last one even the right code is refused until a new code", async () => {
    const phone = newPhone();
    await sendCode(phone);
    for (let i = 1; i <= MAX_TRIES; i++) {
      const r = await verify(phone, "000000");
      expect(r.status).toBe(422);
      const left = MAX_TRIES - i;
      expect(b(r).error.fields).toEqual([{ path: "code", message: left ? `That code is not right. You have ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong codes. Ask for a new one." }]);
    }
    expect(b(await verify(phone)).error.message).toBe("Too many wrong codes. Ask for a new one.");
    expect(fakeOtp.checks).toBe(MAX_TRIES);
    await waitOver(phone);
    expect(b(await sendCode(phone)).sent).toBe(true);
    expect((await verify(phone)).status).toBe(200);
  });

  test("guesses sent at the same moment cannot pass the limit", async () => {
    const phone = newPhone();
    await sendCode(phone);
    const all = await Promise.all(Array.from({ length: 9 }, (_, i) => verify(phone, `00000${i}`)));
    expect(all.every((r) => r.status === 422)).toBe(true);
    expect(fakeOtp.checks).toBe(MAX_TRIES);
  }, 15_000);

  test("an expired code, a code nobody asked for, and a badly typed code", async () => {
    const phone = newPhone();
    expect(b(await verify(phone)).error.fields[0]).toEqual({ path: "code", message: "This code no longer works. Ask for a new one." });
    expect(fakeOtp.checks).toBe(0);
    await sendCode(phone);
    expect(b(await verify(phone, "12345")).error.fields[0].message).toBe("Enter the 6-digit code from the SMS.");
    fakeOtp.expired = true;
    expect(b(await verify(phone)).error.fields[0].message).toBe("This code no longer works. Ask for a new one.");
  });

  test("the right code sent twice (a double click, a lost answer) gives a proof both times; a wrong one after it does not", async () => {
    const phone = newPhone();
    await sendCode(phone);
    const [x, y] = await Promise.all([verify(phone), verify(phone)]);
    expect([x!.status, y!.status]).toEqual([200, 200]);
    expect((await verify(phone)).status).toBe(200);
    expect(fakeOtp.checks).toBe(1);
    for (let i = 0; i < MAX_TRIES; i++) expect((await verify(phone, "000000")).status).toBe(422);
    expect((await verify(phone)).status).toBe(422); // guesses at a confirmed code are limited too
  });
});

describe("which code belongs to which number", () => {
  test("a code is checked only against the newest one sent to that number", async () => {
    const [mine, theirs] = [newPhone(), newPhone()];
    await sendCode(mine); // fake-1
    await sendCode(theirs); // fake-2
    expect((await verify(mine)).status).toBe(200);
    expect([...fakeOtp.waiting]).toEqual(["fake-2"]);
    await waitOver(theirs);
    await sendCode(theirs); // fake-3
    expect((await verify(theirs)).status).toBe(200);
    expect([...fakeOtp.waiting]).toEqual(["fake-2"]);
  });
});

describe("limits on SMS", () => {
  test("asked again within the wait, nothing more is sent, also at the same moment", async () => {
    const phone = newPhone();
    const all = await Promise.all([sendCode(phone), sendCode(phone), sendCode(phone)]);
    expect(all.map((r) => b(r).sent).sort()).toEqual([false, false, true]);
    expect(fakeOtp.sent.length).toBe(1);
    expect((await verify(phone)).status).toBe(200);
  });

  test("per number: an hour, then a day", async () => {
    const phone = newPhone();
    for (let i = 0; i < PER_PHONE_PER_HOUR; i++) {
      expect((await sendCode(phone)).status).toBe(200);
      await waitOver(phone);
    }
    const hour = await sendCode(phone);
    expect(hour.status).toBe(429);
    expect(b(hour).error.message).toBe("Too many codes were sent to this number. Try again in about 60 minutes, or call us.");
    expect(Number(hour.headers.get("retry-after"))).toBeGreaterThan(3500);
    for (let i = PER_PHONE_PER_HOUR; i < PER_PHONE_PER_DAY; i++) {
      await redis.del(`otp:n:p:h:${phoneKey(`+91${phone}`)}`);
      expect((await sendCode(phone)).status).toBe(200);
      await waitOver(phone);
    }
    await redis.del(`otp:n:p:h:${phoneKey(`+91${phone}`)}`);
    expect(b(await sendCode(phone)).error.message).toContain("in about 24 hours");
    expect(fakeOtp.sent.length).toBe(PER_PHONE_PER_DAY);
  });

  test("per visitor, whatever the number", async () => {
    env.TRUST_PROXY = true;
    const from = (ip: string) => post("/enquiries/otp/send", person(newPhone()), { "x-forwarded-for": ip });
    for (let i = 0; i < PER_IP_PER_HOUR; i++) expect((await from("203.0.113.5")).status).toBe(200);
    expect((await from("203.0.113.5")).status).toBe(429);
    expect((await from("203.0.113.6")).status).toBe(200);
    expect(fakeOtp.sent.length).toBe(PER_IP_PER_HOUR + 1);
  });

  test("for the whole site", async () => {
    await setting("finder.phoneOtpDailyLimit", 2);
    expect((await sendCode(newPhone())).status).toBe(200);
    expect((await sendCode(newPhone())).status).toBe(200);
    const r = await sendCode(newPhone());
    expect(r.status).toBe(503);
    expect(b(r).error.message).toBe("We cannot send more codes today. Please call us, or try again tomorrow.");
    expect(fakeOtp.sent.length).toBe(2);
  });

  test("Redis down: no SMS, a plain message, and no proof", async () => {
    const phone = newPhone();
    otpRedis.eval = async () => {
      throw new Error("connect ECONNREFUSED");
    };
    for (const r of [await sendCode(phone), await verify(phone)]) {
      expect(r.status).toBe(503);
      expect(b(r).error.message).toBe("Phone codes are not working right now. Please try again shortly, or call us.");
    }
    expect(fakeOtp).toMatchObject({ sent: [], checks: 0 });
  });

  test("Redis not answering: gives up after about 2 seconds, and sends nothing", async () => {
    otpRedis.eval = () => new Promise(() => {});
    const started = Date.now();
    expect((await sendCode(newPhone())).status).toBe(503);
    expect(Date.now() - started).toBeLessThan(3500);
    expect(fakeOtp.sent).toEqual([]);
  });
});

describe("the provider fails", () => {
  test("a refusal does not use up the student's codes; a timeout does, and the student can ask again at once", async () => {
    const phone = newPhone();
    fakeOtp.fail = new OtpProviderError("no balance", true);
    const r = await sendCode(phone);
    expect(r.status).toBe(503);
    expect(b(r).error.message).toBe("We could not send the code. Please try again shortly, or call us.");
    expect(await redis.get(`otp:n:p:d:${phoneKey(`+91${phone}`)}`)).toBe("0");
    expect(await redis.get("otp:n:all:d")).toBe("0");
    expect(await redis.get("otp:n:i:h:unknown")).toBe("1"); // the visitor's own count stays
    fakeOtp.fail = null;
    expect(b(await sendCode(phone)).sent).toBe(true); // no wait either

    const other = newPhone();
    fakeOtp.fail = new OtpProviderError("timeout", false);
    expect((await sendCode(other)).status).toBe(503);
    expect(await redis.get(`otp:n:p:d:${phoneKey(`+91${other}`)}`)).toBe("1");
    expect(b(await verify(other)).error.fields[0].message).toBe("This code no longer works. Ask for a new one."); // no reference, so nothing to check it with
    fakeOtp.fail = null;
    expect(b(await sendCode(other)).sent).toBe(true); // may ask again at once
    expect((await verify(other)).status).toBe(200);
  });

  test("a check that fails can be tried again with the same code", async () => {
    const phone = newPhone();
    await sendCode(phone);
    fakeOtp.fail = new OtpProviderError("timeout", false);
    expect((await verify(phone)).status).toBe(503);
    fakeOtp.fail = null;
    expect((await verify(phone)).status).toBe(200);
  });
});

describe("no way around it", () => {
  test("the unlock form without a proof, or with a bad one, is refused and not saved", async () => {
    const phone = newPhone();
    const mine = signPhoneProof(`+91${phone}`);
    const old = signPhoneProof(`+91${phone}`, new Date(Date.now() - (PHONE_PROOF_TTL_SEC + 5) * 1000)).proof;
    const othersPhone = signPhoneProof(`+91${newPhone()}`).proof;
    const unlockToken = signUnlockToken("0193a4f2-0000-7000-8000-000000000001", new Date()).token;
    for (const proof of [undefined, "x", `${mine.proof}x`, old, othersPhone, unlockToken]) {
      const r = await enquire(phone, { city: "Pune" }, proof ? { "x-phone-proof": proof } : {});
      expect(r.status).toBe(422);
      expect(b(r).error.fields.map((f: any) => f.path)).toEqual(["phoneProof"]);
    }
    expect(await prisma.enquiry.count()).toBe(0);
    expect(verifyUnlockToken(mine.proof)).toBeNull(); // nor does a proof open the Finder itself
    expect(phoneVerifiedAt(mine.proof, `+91${phone}`)).toBeInstanceOf(Date);
    expect(readPhoneProof(old)).toBeNull();
  });

  test("no token from the honeypot, a repeat within 10 minutes, the daily limit or a replayed key", async () => {
    expect(b(await enquire(newPhone(), { source: "HOME", city: "Pune", website: "x" })).unlockToken).toBeNull();

    const phone = newPhone();
    const v = await enquire(phone, {}, await proofFor(phone));
    expect(b(v).unlockToken).toBeString();
    // Someone else types the same number into a call-back form: they get the enquiry's id, not its token.
    const again = await enquire(phone, { source: "HOME", city: "Pune" });
    expect(b(again)).toMatchObject({ enquiryId: b(v).enquiryId, alreadyReceived: true, unlockToken: null, unlockExpiresAt: null });

    const busy = newPhone();
    for (let i = 0; i < 3; i++) {
      const r = await enquire(busy, { source: "HOME", city: "Pune" });
      await prisma.enquiry.update({ where: { id: b(r).enquiryId }, data: { createdAt: new Date(Date.now() - (60 - i * 15) * 60_000) } });
    }
    const fourth = await enquire(busy, { source: "HOME", city: "Pune" });
    expect(b(fourth)).toMatchObject({ alreadyReceived: true, unlockToken: null });

    const key = { "idempotency-key": "otp-test-replay-1" };
    const p = newPhone();
    const saved = await enquire(p, {}, { ...key, ...(await proofFor(p)) });
    expect(b(saved).unlockToken).toBeString();
    const replay = await enquire(newPhone(), { source: "HOME", city: "Pune" }, key);
    expect(b(replay)).toMatchObject({ enquiryId: b(saved).enquiryId, unlockToken: null });
  });

  test("a confirmed student whose number already has an unconfirmed enquiry is unlocked, and that enquiry is marked", async () => {
    const phone = newPhone();
    const first = await enquire(phone, { source: "HOME", city: "Pune" });
    const r = await enquire(phone, {}, await proofFor(phone));
    expect(r.status).toBe(200);
    expect(b(r)).toMatchObject({ enquiryId: b(first).enquiryId, alreadyReceived: true });
    expect(verifyUnlockToken(b(r).unlockToken)?.enquiryId).toBe(b(first).enquiryId);
    expect((await row(b(first).enquiryId)).phoneVerifiedAt).not.toBeNull();
  });

  test("a confirmed student past the daily limit is unlocked too", async () => {
    const phone = newPhone();
    let last = "";
    for (let i = 0; i < 3; i++) {
      last = b(await enquire(phone, { source: "HOME", city: "Pune" })).enquiryId;
      await prisma.enquiry.update({ where: { id: last }, data: { createdAt: new Date(Date.now() - (60 - i * 15) * 60_000) } });
    }
    const r = await enquire(phone, {}, await proofFor(phone));
    expect(b(r)).toMatchObject({ enquiryId: last, alreadyReceived: true });
    expect(b(r).unlockToken).toBeString();
    expect((await row(last)).phoneVerifiedAt).not.toBeNull();
  });

  test("saving again with the same proof and key returns the same enquiry; another confirmed number on that key is saved, not mixed up", async () => {
    const key = { "idempotency-key": "otp-test-retry-1" };
    const phone = newPhone();
    const headers = { ...key, ...(await proofFor(phone)) };
    const [x, y] = await Promise.all([enquire(phone, {}, headers), enquire(phone, {}, headers)]);
    expect([x!.status, y!.status].sort()).toEqual([200, 201]);
    expect(b(x!).unlockToken).toBe(b(y!).unlockToken);
    expect(b(x!).unlockToken).toBeString();

    const other = newPhone();
    const r = await enquire(other, {}, { ...key, ...(await proofFor(other)) });
    expect(r.status).toBe(201);
    expect((await row(b(r).enquiryId)).phoneE164).toBe(`+91${other}`);
  });
});

describe("staff and deliveries", () => {
  test("the list and detail show a confirmed number; a missing city is fine everywhere; anonymising clears both", async () => {
    const phone = newPhone();
    const id = b(await enquire(phone, {}, await proofFor(phone))).enquiryId as string;
    const plain = b(await enquire(newPhone(), { source: "HOME", city: "Pune" })).enquiryId as string;
    const { email } = await createStaff("ADMIN");
    emails.push(email);
    const h = await loginAs(email);
    const items = b(await call("/admin/enquiries", { headers: h })).items as any[];
    expect(items.find((i) => i.id === id)).toMatchObject({ phoneVerified: true, city: null });
    expect(items.find((i) => i.id === plain)).toMatchObject({ phoneVerified: false, city: "Pune" });
    const detail = b(await call(`/admin/enquiries/${id}`, { headers: h })).enquiry;
    expect(detail.phoneVerifiedAt).toBeString();
    expect(detail.city).toBeNull();

    const e = await row(id);
    const forDelivery = { ...e, receivedAt: e.createdAt, context: {} };
    const cells = sheetRow(forDelivery);
    expect(cells.length).toBe(19);
    expect(cells[SHEET_HEADER.indexOf("City")]).toBe("");
    const mail = alertEmail(forDelivery);
    expect(mail.subject).toBe("New enquiry: Asha Verma (College Finder (see all results))");
    expect(mail.text).not.toMatch(/City|null|undefined/);

    expect((await call(`/admin/enquiries/${id}/anonymise`, { method: "POST", headers: h })).status).toBe(200);
    expect(await row(id)).toMatchObject({ phoneE164: null, phoneVerifiedAt: null });
  });
});

describe("MSG91", () => {
  const PHONE = "+919876543210";
  let calls: Array<{ url: URL; init: RequestInit }> = [];
  const reply = (body: unknown, status = 200) => {
    calls = [];
    http.fetch = async (url, init) => {
      calls.push({ url: new URL(url), init: init! });
      return new Response(JSON.stringify(body), { status });
    };
  };
  beforeEach(() => {
    env.OTP_PROVIDER = "msg91";
    env.MSG91_AUTH_KEY = "secret-key";
    env.MSG91_WIDGET_ID = "widget-1";
  });
  const failure = (p: Promise<unknown>) => p.then(() => { throw new Error("should have failed"); }, (e) => e as OtpProviderError);

  test("send: the widget, the number and the key only in the header; answers with the request id", async () => {
    reply({ type: "success", message: "35686b674f75313534303531" });
    expect(await msg91Provider.send(PHONE)).toBe("35686b674f75313534303531");
    const { url, init } = calls[0]!;
    expect(url.href).toBe("https://api.msg91.com/api/v5/widget/sendOtp");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ widgetId: "widget-1", identifier: "919876543210" });
    expect((init.headers as Record<string, string>).authkey).toBe("secret-key");
  });

  test("verify: `type` decides, not the HTTP status", async () => {
    for (const [body, want] of [
      [{ type: "success", message: "eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.e30.x" }, "ok"],
      [{ type: "error", code: 705, message: "invalid otp" }, "wrong"],
      [{ type: "error", code: 704, message: "verification limit exceeded" }, "expired"],
      [{ type: "error", code: 703, message: "otp already verifed" }, "expired"],
      [{ type: "error", message: "OTP expired" }, "expired"],
    ] as const) {
      reply(body);
      expect(await msg91Provider.verify("req12345", "123456")).toBe(want);
    }
    expect(calls[0]!.url.href).toBe("https://api.msg91.com/api/v5/widget/verifyOtp");
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ widgetId: "widget-1", reqId: "req12345", otp: "123456" });
  });

  test("refusals and outages are told apart, and no error holds the number, code or key", async () => {
    reply({ type: "error", status: "fail", message: "Invalid request", hasError: true }, 403);
    expect(await failure(msg91Provider.send(PHONE))).toMatchObject({ refused: true, message: "MSG91 answered 403: Invalid request" });
    reply({ code: "201", type: "error", message: "AuthenticationFailure" });
    const badKey = await failure(msg91Provider.send(PHONE));
    expect(badKey.refused).toBe(true);
    reply({ type: "error", message: "Invalid Email/Mobile 919876543210" });
    const refused = await failure(msg91Provider.send(PHONE));
    expect(refused).toMatchObject({ refused: true, message: "MSG91 refused to send: Invalid Email/Mobile #" });
    // "Sent", but with a token (Invisible OTP left on) or nothing in place of the request id: never usable.
    for (const message of ["eyJ0eXAi.e30.sig", "", undefined]) {
      reply({ type: "success", message });
      expect((await failure(msg91Provider.send(PHONE))).refused).toBe(false);
    }
    reply({}, 502);
    expect((await failure(msg91Provider.send(PHONE))).refused).toBe(false);
    reply("not what we expect");
    expect((await failure(msg91Provider.verify("req12345", "123456"))).refused).toBe(false);
    reply({ type: "error", message: "AuthenticationFailure", code: 401 });
    expect(await failure(msg91Provider.verify("req12345", "123456"))).toBeInstanceOf(OtpProviderError);
    http.fetch = async (url, init) => {
      throw new Error(`Unable to connect to ${url} with ${init?.body}`);
    };
    const down = await failure(msg91Provider.send(PHONE));
    for (const e of [badKey, refused, down]) expect(e.message).not.toMatch(/9876543210|123456|secret-key/);
  });

  test("nothing private is logged when MSG91 fails", async () => {
    const lines: string[] = [];
    const real = { error: logger.error, info: logger.info, warn: logger.warn };
    const keep = (...args: unknown[]) => void lines.push(JSON.stringify(args, (_k, v) => (v instanceof Error ? { m: v.message, s: v.stack, ...v } : v)));
    Object.assign(logger, { error: keep, info: keep, warn: keep });
    try {
      reply({ type: "success", message: "35686b674f75313534303531" });
      expect((await sendCode("9876543210")).status).toBe(200);
      http.fetch = async (url, init) => {
        throw Object.assign(new Error(`Unable to connect to ${url} with ${init?.body}`), { path: url });
      };
      expect((await sendCode("9876543211")).status).toBe(503);
      expect((await verify("9876543210", "654321")).status).toBe(503);
    } finally {
      Object.assign(logger, real);
    }
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("\n")).not.toMatch(/987654321|654321|secret-key|35686b67|widget-1/);
  });
});
