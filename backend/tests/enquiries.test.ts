import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { invalidate } from "../src/lib/cache";
import { prisma } from "../src/lib/prisma";
import { closeEnquiryQueue, deliveryJobId, enquiryQueue, enquiryQueueHooks } from "../src/modules/enquiry/enquiry.queue";
import { maskPhone, normaliseIndianMobile } from "../src/modules/enquiry/phone";
import { signUnlockToken, verifyUnlockToken } from "../src/modules/enquiry/unlock-token";
import { cleanup, createStaff, loginAs } from "./admin-helpers";
import { call } from "./helpers";
import { EXACT_CSV, EXACT_CUTOFFS } from "./neet-fixtures";

const emails: string[] = [];
const realAdd = enquiryQueueHooks.add;

async function wipe() {
  await prisma.enquiry.deleteMany(); // deliveries and notes cascade
  enquiryQueueHooks.add = realAdd;
}
beforeEach(wipe);
afterAll(async () => {
  await wipe();
  await prisma.neetExamYear.deleteMany();
  await prisma.source.deleteMany({ where: { title: "Enquiry test NTA notice" } });
  await invalidate("neet");
  await enquiryQueue().obliterate({ force: true });
  await closeEnquiryQueue();
  await cleanup(emails);
});

let seq = 0;
/** A fresh valid mobile per call, so tests never share a phone by accident. */
const newPhone = () => `9${String(Date.now() % 1e6).padStart(6, "0")}${String(seq++ % 1000).padStart(3, "0")}`;
const form = (over: Record<string, unknown> = {}) => ({ name: "Asha Verma", phone: newPhone(), city: "Lucknow", consent: true, source: "HEADER_CTA", ...over });
const send = (json: unknown, headers: Record<string, string> = {}) => call("/enquiries", { method: "POST", json, headers });
const body = (r: { body: unknown }) => r.body as any;

describe("phone numbers", () => {
  test("Indian mobiles in the usual shapes become +91 numbers", () => {
    for (const raw of ["9876543210", "98765 43210", "+91 98765 43210", "+91-98765-43210", "919876543210", "09876543210", " (98765) 43210 "]) {
      expect(normaliseIndianMobile(raw)).toBe("+919876543210");
    }
  });
  test("other numbers are refused", () => {
    for (const raw of ["", "5876543210", "987654321", "98765432101", "+1 9876543210", "+44 7911 123456", "98765abc10", "0011234567"]) {
      expect(normaliseIndianMobile(raw)).toBeNull();
    }
  });
  test("masking keeps the first two and last three digits", () => {
    expect(maskPhone("+919876543210")).toBe("+91 98xxxxx210");
    expect(maskPhone(null)).toBeNull();
  });
});

describe("unlock token", () => {
  const at = new Date("2026-12-01T10:00:00Z");
  test("a signed token verifies until it expires 30 days later", () => {
    const { token, expiresAt } = signUnlockToken("0193a4f2-0000-7000-8000-000000000001", at);
    expect(expiresAt.toISOString()).toBe("2026-12-31T10:00:00.000Z");
    expect(verifyUnlockToken(token, new Date("2026-12-30T00:00:00Z"))).toEqual({ enquiryId: "0193a4f2-0000-7000-8000-000000000001", expiresAt });
    expect(verifyUnlockToken(token, new Date("2026-12-31T10:00:01Z"))).toBeNull();
  });
  test("the same enquiry always gets the same token", () => {
    expect(signUnlockToken("e1", at).token).toBe(signUnlockToken("e1", at).token);
  });
  test("tampered, forged or malformed tokens are refused", () => {
    const { token } = signUnlockToken("e1", at);
    const [payload, sig] = token.split(".");
    const otherPayload = Buffer.from(JSON.stringify({ e: "e2", x: 4_000_000_000 })).toString("base64url");
    const now = new Date("2026-12-02T00:00:00Z");
    expect(verifyUnlockToken(`${otherPayload}.${sig}`, now)).toBeNull();
    expect(verifyUnlockToken(`${payload}.${sig}x`, now)).toBeNull();
    expect(verifyUnlockToken(signUnlockToken("e1", at, "another-secret").token, now)).toBeNull();
    for (const bad of [null, undefined, "", "abc", `${payload}.${sig}.extra`, "x".repeat(600)]) expect(verifyUnlockToken(bad, now)).toBeNull();
  });
});

describe("POST /enquiries", () => {
  test("a good form is saved with two pending deliveries and answered with an unlock token", async () => {
    const res = await send(form({ phone: "+91 98111 22333", source: "CONTACT", message: "  Please call after 6 pm.  ", pageUrl: "/contact" }), { "user-agent": "TestBrowser/1.0" });
    expect(res.status).toBe(201);
    const out = body(res);
    expect(out.alreadyReceived).toBe(false);
    expect(verifyUnlockToken(out.unlockToken)?.enquiryId).toBe(out.enquiryId);

    const row = await prisma.enquiry.findUniqueOrThrow({ where: { id: out.enquiryId }, include: { deliveries: true } });
    expect(row).toMatchObject({ name: "Asha Verma", phoneE164: "+919811122333", city: "Lucknow", message: "Please call after 6 pm.", source: "CONTACT", consent: true, consentTextVersion: 0, pageUrl: "/contact", userAgent: "TestBrowser/1.0", status: "NEW", isRepeat: false });
    expect(row.deliveries.map((d) => `${d.channel}:${d.status}`).sort()).toEqual(["EMAIL:PENDING", "GOOGLE_SHEET:PENDING"]);
    // queued for the worker, one job per channel
    expect(await enquiryQueue().getJob(deliveryJobId(out.enquiryId, "EMAIL"))).toBeTruthy();
    expect(await enquiryQueue().getJob(deliveryJobId(out.enquiryId, "GOOGLE_SHEET"))).toBeTruthy();
  });

  test("the home page form is saved with source HOME", async () => {
    const res = await send(form({ source: "HOME", pageUrl: "/" }));
    expect(res.status).toBe(201);
    const row = await prisma.enquiry.findUniqueOrThrow({ where: { id: body(res).enquiryId } });
    expect(row.source).toBe("HOME");
  });

  test("every problem comes back at once, in plain words", async () => {
    const res = await send(form({ name: " A ", phone: "12345", city: "x", consent: false }));
    expect(res.status).toBe(422);
    expect(body(res).error.message).toBe("Please fix 4 things below.");
    expect(body(res).error.fields).toEqual([
      { path: "name", message: "Enter your name (2 to 80 characters)." },
      { path: "phone", message: "Enter a 10-digit Indian mobile number, such as 98765 43210." },
      { path: "city", message: "Enter your city (2 to 80 characters)." },
      { path: "consent", message: "Tick this box so we're allowed to call you." },
    ]);
    expect(await prisma.enquiry.count()).toBe(0);
  });

  test("names with digits or markup are refused; Indian-script names are fine", async () => {
    expect(body(await send(form({ name: "<b>Bot</b>" }))).error.fields[0].path).toBe("name");
    expect(body(await send(form({ name: "R2D2" }))).error.fields[0].path).toBe("name");
    expect((await send(form({ name: "आशा वर्मा", city: "लखनऊ" }))).status).toBe(201);
    expect((await send(form({ name: "D'Souza-Rao S." }))).status).toBe(201);
  });

  test("missing fields and a wrong source are refused by the schema", async () => {
    const res = await send({ name: "Asha", source: "NOPE" });
    expect(res.status).toBe(422);
    expect(body(res).error.code).toBe("VALIDATION_FAILED");
  });

  test("the honeypot answers like a success but saves nothing", async () => {
    const res = await send(form({ website: "http://spam.example" }));
    expect(res.status).toBe(201);
    expect(body(res).enquiryId).toBeString();
    expect(await prisma.enquiry.count()).toBe(0);
  });

  test("a double-click with the same Idempotency-Key stores one enquiry and returns the same answer", async () => {
    const f = form();
    const key = { "idempotency-key": "form-3f2a9c1e-click" };
    const [a, b] = await Promise.all([send(f, key), send(f, key)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(body(a).enquiryId).toBe(body(b).enquiryId);
    expect(body(a).unlockToken).toBe(body(b).unlockToken);
    const again = await send(f, key);
    expect(again.status).toBe(200);
    expect(body(again)).toMatchObject({ enquiryId: body(a).enquiryId, alreadyReceived: true });
    expect(await prisma.enquiry.count()).toBe(1);
  });

  test("the same phone within 10 minutes returns the existing enquiry; a later one is a repeat", async () => {
    const phone = newPhone();
    const first = await send(form({ phone }));
    const second = await send(form({ phone: `+91 ${phone}`, name: "Asha V" }));
    expect(second.status).toBe(200);
    expect(body(second)).toMatchObject({ enquiryId: body(first).enquiryId, alreadyReceived: true });

    await prisma.enquiry.update({ where: { id: body(first).enquiryId }, data: { createdAt: new Date(Date.now() - 11 * 60_000) } });
    const later = await send(form({ phone }));
    expect(later.status).toBe(201);
    const row = await prisma.enquiry.findUniqueOrThrow({ where: { id: body(later).enquiryId } });
    expect(row).toMatchObject({ isRepeat: true, repeatOfId: body(first).enquiryId });
  });

  test("more than 3 a day from one phone returns the latest instead of storing more", async () => {
    const phone = newPhone();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await send(form({ phone }));
      expect(r.status).toBe(201);
      ids.push(body(r).enquiryId);
      await prisma.enquiry.update({ where: { id: body(r).enquiryId }, data: { createdAt: new Date(Date.now() - (60 - i * 15) * 60_000) } });
    }
    const fourth = await send(form({ phone }));
    expect(fourth.status).toBe(200);
    expect(body(fourth).enquiryId).toBe(ids[2]!);
    expect(await prisma.enquiry.count({ where: { phoneE164: `+91${phone}` } })).toBe(3);
  });

  test("a Redis outage still saves the enquiry; its deliveries stay pending", async () => {
    enquiryQueueHooks.add = async () => {
      throw new Error("connect ECONNREFUSED");
    };
    const res = await send(form());
    expect(res.status).toBe(201);
    const row = await prisma.enquiry.findUniqueOrThrow({ where: { id: body(res).enquiryId }, include: { deliveries: true } });
    expect(row.deliveries.every((d) => d.status === "PENDING")).toBe(true);
    expect(await enquiryQueue().getJob(deliveryJobId(row.id, "EMAIL"))).toBeFalsy();
  });

  test("a slow Redis does not hold up the answer for more than about 2 seconds", async () => {
    enquiryQueueHooks.add = () => new Promise(() => {}); // never settles
    const started = Date.now();
    const res = await send(form());
    expect(res.status).toBe(201);
    expect(Date.now() - started).toBeLessThan(3500);
  });

  test("context: unknown slugs are dropped, a bad page address is ignored, and no rank is guessed without data", async () => {
    const res = await send(
      form({
        pageUrl: "javascript:alert(1)",
        context: { score: 600, category: "OBC", budgetInr: 3_500_000, homeStateSlug: "no-such-state", studyPreference: "ABROAD", countrySlugs: ["nowhere"], collegeSlugs: ["not-a-college"], searchText: " MBBS under 35 lakh " },
      }),
    );
    expect(res.status).toBe(201);
    const row = await prisma.enquiry.findUniqueOrThrow({ where: { id: body(res).enquiryId } });
    expect(row.pageUrl).toBeNull();
    expect(row.context).toMatchObject({
      score: 600,
      category: "OBC",
      rank: null,
      rankNote: "Rank not worked out: NEET rank data is not published yet.",
      budgetInr: 3_500_000,
      homeStateSlug: null,
      studyPreference: "ABROAD",
      countrySlugs: [],
      collegeSlugs: [],
      searchText: "MBBS under 35 lakh",
    });
  });

  test("the rank is worked out on the server from the score; a rank sent by the site is ignored", async () => {
    const u = await createStaff("ADMIN");
    emails.push(u.email);
    const h = await loginAs(u.email);
    const source = await prisma.source.create({ data: { kind: "NTA", title: "Enquiry test NTA notice", publisher: "National Testing Agency", url: "https://exams.nta.ac.in/NEET/" } });
    const created = await call("/admin/neet/years", { method: "POST", headers: h, json: { year: 2024, appeared: 100, sourceId: source.id, checkedAt: new Date(Date.now() - 86_400_000).toISOString() } });
    expect(created.status).toBe(201);
    expect((await call("/admin/neet/years/2024/distribution", { method: "PUT", headers: h, json: { csv: EXACT_CSV } })).status).toBe(200);
    expect((await call("/admin/neet/years/2024/cutoffs", { method: "PUT", headers: h, json: { cutoffs: EXACT_CUTOFFS } })).status).toBe(200);
    expect((await call("/admin/neet/years/2024/publish", { method: "POST", headers: h })).status).toBe(200);

    const expected = body(await call("/neet/rank?score=600&category=OBC")).result;
    const res = await send(form({ source: "PREDICTOR", context: { score: 600, category: "OBC", rank: { from: 1, to: 1 } } }));
    expect(res.status).toBe(201);
    const row = await prisma.enquiry.findUniqueOrThrow({ where: { id: body(res).enquiryId } });
    expect(row.context).toMatchObject({ rank: { year: 2024, outcome: expected.outcome, allIndiaRank: expected.allIndiaRank, categoryRank: expected.categoryRank }, rankNote: null });
    expect((row.context as any).rank.allIndiaRank).not.toEqual({ from: 1, to: 1 });
  });

  test("the consent version stored is the active ENQUIRY_CONSENT text", async () => {
    await prisma.disclaimer.create({ data: { key: "ENQUIRY_CONSENT", version: 3, text: "I agree that {brandName} may call or WhatsApp me." } });
    try {
      await invalidate("site");
      const res = await send(form());
      const row = await prisma.enquiry.findUniqueOrThrow({ where: { id: body(res).enquiryId } });
      expect(row.consentTextVersion).toBe(3);
    } finally {
      await prisma.disclaimer.deleteMany({ where: { key: "ENQUIRY_CONSENT", version: 3 } });
      await invalidate("site");
    }
  });
});
