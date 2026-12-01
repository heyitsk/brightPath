import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { UnrecoverableError } from "bullmq";
import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
import { deliveryAdapters, realDeliveryAdapters } from "../src/modules/enquiry/delivery";
import { alertEmail, SHEET_HEADER, sheetRow } from "../src/modules/enquiry/delivery/content";
import { createFakeAdapter, type FakeAdapter } from "../src/modules/enquiry/delivery/fake";
import { forgetGoogleToken, googleSheetsAdapter, signServiceAccountJwt } from "../src/modules/enquiry/delivery/google-sheets";
import { resendAdapter } from "../src/modules/enquiry/delivery/resend";
import { http, PermanentDeliveryError, type EnquiryForDelivery } from "../src/modules/enquiry/delivery/types";
import { closeEnquiryQueue, deliveryJobId, enquiryQueue } from "../src/modules/enquiry/enquiry.queue";
import { deliverOnce, requeueDelivery, startEnquiryWorker, sweepPendingDeliveries } from "../src/modules/enquiry/enquiry.worker";
import { call } from "./helpers";

const realFetch = http.fetch;
const savedEnv = { ...env };
let sheet: FakeAdapter;
let mail: FakeAdapter;

async function wipe() {
  await prisma.enquiry.deleteMany();
  await prisma.siteSetting.deleteMany({ where: { key: "enquiry.alertEmails" } });
  await enquiryQueue().obliterate({ force: true });
}
beforeEach(async () => {
  await wipe();
  sheet = createFakeAdapter("GOOGLE_SHEET");
  mail = createFakeAdapter("EMAIL");
  deliveryAdapters.GOOGLE_SHEET = sheet;
  deliveryAdapters.EMAIL = mail;
});
afterEach(() => {
  Object.assign(deliveryAdapters, realDeliveryAdapters);
  Object.assign(env, savedEnv);
  http.fetch = realFetch;
  forgetGoogleToken();
});
afterAll(async () => {
  await wipe();
  await closeEnquiryQueue();
});

let seq = 0;
async function makeEnquiry(over: Record<string, unknown> = {}, createdAgoMs = 0) {
  seq++;
  const createdAt = new Date(Date.now() - createdAgoMs);
  return prisma.enquiry.create({
    data: {
      name: "Asha Verma",
      phoneE164: `+9198${String(seq).padStart(8, "0")}`,
      city: "Lucknow",
      source: "PREDICTOR",
      consent: true,
      consentTextVersion: 0,
      consentAt: createdAt,
      createdAt,
      context: {
        score: 600,
        category: "OBC",
        pwd: false,
        rank: { year: 2024, outcome: "OK", allIndiaRank: { from: 15, to: 44 }, categoryRank: { from: 6, to: 15 }, approximate: false, qualified: true },
        rankNote: null,
        budgetInr: 3_500_000,
        homeStateSlug: "uttar-pradesh",
        studyPreference: "ABROAD",
        countrySlugs: ["russia"],
        collegeSlugs: [],
        searchText: null,
      },
      deliveries: { create: [{ channel: "GOOGLE_SHEET", createdAt }, { channel: "EMAIL", createdAt }] },
      ...over,
    },
  });
}
const delivery = (enquiryId: string, channel: "GOOGLE_SHEET" | "EMAIL") => prisma.enquiryDelivery.findUniqueOrThrow({ where: { enquiryId_channel: { enquiryId, channel } } });
const first = { attemptsMade: 0, maxAttempts: 8 };

describe("deliverOnce", () => {
  test("sends, records SENT with the provider's reference, and does not send twice", async () => {
    const e = await makeEnquiry();
    expect(await deliverOnce(e.id, "EMAIL", first)).toBe("sent");
    expect(await delivery(e.id, "EMAIL")).toMatchObject({ status: "SENT", attempts: 1, externalRef: "email-ref-1", lastError: null });
    expect(mail.sent[0]).toMatchObject({ id: e.id, name: "Asha Verma", phoneE164: e.phoneE164 });
    expect(await deliverOnce(e.id, "EMAIL", first)).toBe("already-sent");
    expect(mail.sent).toHaveLength(1);
  });

  test("a temporary failure stays PENDING for a retry; the last attempt marks it FAILED", async () => {
    const e = await makeEnquiry();
    mail.failTimes = 10;
    await expect(deliverOnce(e.id, "EMAIL", first)).rejects.toThrow("EMAIL provider answered 503");
    expect(await delivery(e.id, "EMAIL")).toMatchObject({ status: "PENDING", attempts: 1, lastError: "EMAIL provider answered 503" });
    await expect(deliverOnce(e.id, "EMAIL", { attemptsMade: 7, maxAttempts: 8 })).rejects.toThrow();
    expect(await delivery(e.id, "EMAIL")).toMatchObject({ status: "FAILED", attempts: 2 });
  });

  test("a permanent refusal fails at once and stops BullMQ retrying", async () => {
    const e = await makeEnquiry();
    sheet.failPermanently = "Google Sheets answered 403: share the Sheet";
    await expect(deliverOnce(e.id, "GOOGLE_SHEET", first)).rejects.toBeInstanceOf(UnrecoverableError);
    expect(await delivery(e.id, "GOOGLE_SHEET")).toMatchObject({ status: "FAILED", lastError: "Google Sheets answered 403: share the Sheet" });
  });

  test("one channel failing does not stop the other", async () => {
    const e = await makeEnquiry();
    sheet.failPermanently = "broken";
    await expect(deliverOnce(e.id, "GOOGLE_SHEET", first)).rejects.toThrow();
    expect(await deliverOnce(e.id, "EMAIL", first)).toBe("sent");
    expect((await delivery(e.id, "GOOGLE_SHEET")).status).toBe("FAILED");
    expect((await delivery(e.id, "EMAIL")).status).toBe("SENT");
  });

  test("a channel not set up yet stays PENDING without using an attempt", async () => {
    const e = await makeEnquiry();
    mail.notReady = "RESEND_API_KEY is not set on the server.";
    expect(await deliverOnce(e.id, "EMAIL", first)).toBe("not-ready");
    expect(await delivery(e.id, "EMAIL")).toMatchObject({ status: "PENDING", attempts: 0, lastError: "Not set up yet: RESEND_API_KEY is not set on the server." });
    expect(mail.sent).toHaveLength(0);
  });

  test("an anonymised enquiry is never sent", async () => {
    const e = await makeEnquiry({ anonymisedAt: new Date() });
    expect(await deliverOnce(e.id, "EMAIL", first)).toBe("skipped");
    expect(await delivery(e.id, "EMAIL")).toMatchObject({ status: "FAILED", lastError: "Not sent: the enquiry was anonymised first." });
    expect(mail.sent).toHaveLength(0);
  });
});

describe("sweep", () => {
  test("queues old PENDING deliveries of ready channels only, and nothing that already has a job", async () => {
    const old = await makeEnquiry({}, 10 * 60_000);
    const fresh = await makeEnquiry({}, 60_000);
    const done = await makeEnquiry({}, 10 * 60_000);
    await prisma.enquiryDelivery.updateMany({ where: { enquiryId: done.id }, data: { status: "SENT" } });
    mail.notReady = "not set up";

    expect(await sweepPendingDeliveries()).toEqual({ queued: 1, notReady: ["EMAIL"] });
    expect(await enquiryQueue().getJob(deliveryJobId(old.id, "GOOGLE_SHEET"))).toBeTruthy();
    expect(await enquiryQueue().getJob(deliveryJobId(old.id, "EMAIL"))).toBeFalsy();
    expect(await enquiryQueue().getJob(deliveryJobId(fresh.id, "GOOGLE_SHEET"))).toBeFalsy();

    // a second sweep does not double-queue the waiting job
    expect((await sweepPendingDeliveries()).queued).toBe(0);

    // once email is set up, the enquiries that waited go out
    mail.notReady = null;
    expect((await sweepPendingDeliveries()).queued).toBe(1);
    expect(await enquiryQueue().getJob(deliveryJobId(old.id, "EMAIL"))).toBeTruthy();
  });

  test("nothing is swept while no channel is ready", async () => {
    await makeEnquiry({}, 10 * 60_000);
    sheet.notReady = "x";
    mail.notReady = "y";
    expect(await sweepPendingDeliveries()).toEqual({ queued: 0, notReady: ["GOOGLE_SHEET", "EMAIL"] });
  });

  test("requeue leaves a job that is still waiting alone", async () => {
    const e = await makeEnquiry();
    expect(await requeueDelivery(e.id, "EMAIL")).toBe(true);
    expect(await requeueDelivery(e.id, "EMAIL")).toBe(false);
  });
});

describe("the worker end to end", () => {
  test("an enquiry sent through the API reaches both channels", async () => {
    const { worker, stop } = await startEnquiryWorker();
    try {
      const res = await call("/enquiries", { method: "POST", json: { name: "Ravi Kumar", phone: "98765 11122", city: "Patna", consent: true, source: "HEADER_CTA" } });
      expect(res.status).toBe(201);
      const id = (res.body as any).enquiryId as string;
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        const rows = await prisma.enquiryDelivery.findMany({ where: { enquiryId: id } });
        if (rows.length === 2 && rows.every((r) => r.status === "SENT")) break;
        await Bun.sleep(100);
      }
      const rows = await prisma.enquiryDelivery.findMany({ where: { enquiryId: id } });
      expect(rows.map((r) => r.status)).toEqual(["SENT", "SENT"]);
      expect(sheet.sent[0]?.name).toBe("Ravi Kumar");
      expect(mail.sent[0]?.phoneE164).toBe("+919876511122");
      expect(worker.isRunning()).toBe(true);

      // "Send again" after a finished job replaces it (BullMQ would otherwise ignore the same job id)
      const done = await enquiryQueue().getJob(deliveryJobId(id, "EMAIL"));
      expect(await done?.getState()).toBe("completed");
      expect(await requeueDelivery(id, "EMAIL")).toBe(true);
    } finally {
      await stop();
    }
  });
});

// ---- what counsellors receive ---------------------------------------------------------

const sample = (over: Partial<EnquiryForDelivery> = {}): EnquiryForDelivery => ({
  id: "0193a4f2-0000-7000-8000-000000000001",
  receivedAt: new Date("2026-12-01T09:30:00Z"),
  name: "Asha <b>Verma</b>",
  phoneE164: "+919876543210",
  city: "Lucknow",
  message: "Call after 6 & before 9",
  source: "PREDICTOR",
  status: "NEW",
  isRepeat: true,
  pageUrl: "/neet-rank-predictor",
  context: {
    score: 600,
    category: "OBC",
    pwd: false,
    rank: { year: 2024, outcome: "OK", allIndiaRank: { from: 12345, to: 12400 }, categoryRank: { from: 4000, to: 4010 }, approximate: true, qualified: true },
    budgetInr: 3_500_000,
    studyPreference: "ABROAD",
    countrySlugs: ["russia", "georgia"],
    collegeSlugs: [],
  },
  ...over,
});

describe("alert content", () => {
  test("the email has every detail in plain words, India time and the admin link, with HTML escaped", () => {
    env.PUBLIC_SITE_URL = "https://mbbspathfinder.com";
    const m = alertEmail(sample());
    expect(m.subject).toBe("New enquiry: Asha <b>Verma</b>, Lucknow (Rank predictor)");
    expect(m.text).toContain("Phone: +919876543210");
    expect(m.text).toContain("Received: 1 Dec 2026, 3:00 pm IST");
    expect(m.text).toContain("NEET: Score 600, OBC. AIR 12,345 to 12,400 (NEET 2024, approximate); OBC rank 4,000 to 4,010.");
    expect(m.text).toContain("Budget: ₹35 lakh for the whole course");
    expect(m.text).toContain("Wants to study: Abroad");
    expect(m.text).toContain("Repeat: Yes, this number has enquired before");
    expect(m.text).toContain("Open in the admin: https://mbbspathfinder.com/admin/enquiries/0193a4f2-0000-7000-8000-000000000001");
    expect(m.html).toContain("Asha &lt;b&gt;Verma&lt;/b&gt;");
    expect(m.html).toContain("Call after 6 &amp; before 9");
    expect(m.html).not.toContain("<b>Verma");
  });

  test("without published rank data the email says why there is no rank", () => {
    const m = alertEmail(sample({ context: { score: 600, category: "OBC", rank: null, rankNote: "Rank not worked out: NEET rank data is not published yet." } }));
    expect(m.text).toContain("NEET: Score 600, OBC. Rank not worked out: NEET rank data is not published yet.");
  });

  test("the Sheet row lines up with the header", () => {
    const row = sheetRow(sample());
    expect(row).toHaveLength(SHEET_HEADER.length);
    expect(row[0]).toBe("0193a4f2-0000-7000-8000-000000000001");
    expect(row[SHEET_HEADER.indexOf("Rank")]).toBe("AIR 12,345 to 12,400 (NEET 2024, approx.)");
    expect(row[SHEET_HEADER.indexOf("Countries")]).toBe("russia, georgia");
    expect(row[SHEET_HEADER.indexOf("Status")]).toBe("NEW");
  });
});

// ---- providers, against a fake network ---------------------------------------------------

type Seen = { url: string; init: RequestInit };
function fakeNetwork(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  http.fetch = async (url, init = {}) => {
    seen.push({ url, init });
    return handler(url, init);
  };
  return seen;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Resend adapter", () => {
  const ready = async () => {
    env.RESEND_API_KEY = "re_test_key";
    env.EMAIL_FROM = "BrightPath <alerts@mbbspathfinder.com>";
    await prisma.siteSetting.create({ data: { key: "enquiry.alertEmails", value: ["a@counsellors.example", "b@counsellors.example"] } });
  };

  test("says why it is not ready", async () => {
    env.RESEND_API_KEY = null;
    expect(await resendAdapter.notReadyReason()).toBe("RESEND_API_KEY is not set on the server.");
    env.RESEND_API_KEY = "re_test_key";
    expect(await resendAdapter.notReadyReason()).toContain("enquiry.alertEmails");
    await prisma.siteSetting.create({ data: { key: "enquiry.alertEmails", value: ["a@counsellors.example"] } });
    expect(await resendAdapter.notReadyReason()).toBeNull();
  });

  test("sends one email to every counsellor with an idempotency key", async () => {
    await ready();
    const seen = fakeNetwork(() => json({ id: "email_123" }));
    expect(await resendAdapter.send(sample())).toEqual({ externalRef: "email_123" });
    const h = seen[0]!.init.headers as Record<string, string>;
    expect(seen[0]!.url).toBe("https://api.resend.com/emails");
    expect(h.authorization).toBe("Bearer re_test_key");
    expect(h["idempotency-key"]).toBe("enquiry-0193a4f2-0000-7000-8000-000000000001");
    const sent = JSON.parse(seen[0]!.init.body as string);
    expect(sent).toMatchObject({ from: "BrightPath <alerts@mbbspathfinder.com>", to: ["a@counsellors.example", "b@counsellors.example"] });
    expect(sent.subject).toContain("New enquiry");
  });

  test("a refused request is permanent; a server error or timeout is retried", async () => {
    await ready();
    fakeNetwork(() => json({ message: "The from address domain is not verified" }, 403));
    await expect(resendAdapter.send(sample())).rejects.toBeInstanceOf(PermanentDeliveryError);
    fakeNetwork(() => json({ message: "busy" }, 503));
    const err = await resendAdapter.send(sample()).catch((e) => e);
    expect(err).not.toBeInstanceOf(PermanentDeliveryError);
    expect(err.message).toContain("Resend answered 503");
    fakeNetwork(() => {
      throw new Error("The operation timed out.");
    });
    await expect(resendAdapter.send(sample())).rejects.toThrow("Resend could not be reached: The operation timed out.");
  });
});

describe("Google Sheets adapter", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const account = { client_email: "sheets-bot@brightpath.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
  const ready = () => {
    env.GOOGLE_SERVICE_ACCOUNT_JSON_B64 = Buffer.from(JSON.stringify(account)).toString("base64");
    env.GOOGLE_SHEET_ID = "sheet123";
    env.GOOGLE_SHEET_TAB = "Enquiries";
  };
  /** A fake Google: checks the JWT, serves column A from `ids`, and records appended rows. */
  function fakeGoogle(ids: string[], opts: { appendStatus?: number } = {}) {
    const appended: string[][] = [];
    let tokens = 0;
    const seen = fakeNetwork(async (url, init) => {
      if (url === "https://oauth2.googleapis.com/token") {
        const assertion = new URLSearchParams(init.body as string).get("assertion")!;
        const [h, c, s] = assertion.split(".");
        const valid = createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s!, "base64url"));
        if (!valid) return json({ error: "invalid_grant" }, 400);
        tokens++;
        return json({ access_token: `token-${tokens}`, expires_in: 3600 });
      }
      if (url.includes(":append")) {
        if (opts.appendStatus) return json({ error: { message: "The caller does not have permission" } }, opts.appendStatus);
        const rows = JSON.parse(init.body as string).values as string[][];
        appended.push(...rows);
        return json({ updates: { updatedRange: `Enquiries!A${ids.length + 1}:S${ids.length + rows.length}` } });
      }
      return json(ids.length ? { values: [ids] } : {});
    });
    return { seen, appended, tokens: () => tokens };
  }

  test("the JWT is signed with the service account key and asks only for Sheets access", () => {
    const jwt = signServiceAccountJwt(account, 1_800_000_000);
    const [h, c, s] = jwt.split(".");
    expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s!, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(c!, "base64url").toString())).toEqual({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    });
  });

  test("not ready until the key and the Sheet id are set", async () => {
    env.GOOGLE_SERVICE_ACCOUNT_JSON_B64 = null;
    env.GOOGLE_SHEET_ID = null;
    expect(await googleSheetsAdapter.notReadyReason()).toContain("GOOGLE_SHEET_ID");
    ready();
    expect(await googleSheetsAdapter.notReadyReason()).toBeNull();
  });

  test("an empty Sheet gets the header row first; the row is written as plain values", async () => {
    ready();
    const g = fakeGoogle([]);
    const out = await googleSheetsAdapter.send(sample());
    expect(g.appended).toHaveLength(2);
    expect(g.appended[0]).toEqual(SHEET_HEADER);
    expect(g.appended[1]![0]).toBe(sample().id);
    expect(out.externalRef).toBe("Enquiries!A1:S2");
    const appendCall = g.seen.find((s) => s.url.includes(":append"))!;
    expect(appendCall.url).toContain("valueInputOption=RAW");
    expect(appendCall.url).toContain(encodeURIComponent("'Enquiries'!A1"));
    expect((appendCall.init.headers as Record<string, string>).authorization).toBe("Bearer token-1");
  });

  test("a retry after a timed-out append finds the row and does not add a second one", async () => {
    ready();
    const g = fakeGoogle(["Enquiry id", "someone-else", sample().id]);
    expect(await googleSheetsAdapter.send(sample())).toEqual({ externalRef: "'Enquiries'!A3" });
    expect(g.appended).toHaveLength(0);
  });

  test("the access token is reused between sends", async () => {
    ready();
    const g = fakeGoogle(["Enquiry id"]);
    await googleSheetsAdapter.send(sample());
    await googleSheetsAdapter.send(sample({ id: "0193a4f2-0000-7000-8000-000000000002" }));
    expect(g.tokens()).toBe(1);
  });

  test("a Sheet that is not shared fails for good with the fix in plain words", async () => {
    ready();
    fakeGoogle(["Enquiry id"], { appendStatus: 403 });
    const err = await googleSheetsAdapter.send(sample()).catch((e) => e);
    expect(err).toBeInstanceOf(PermanentDeliveryError);
    expect(err.message).toContain("is shared (Editor) with sheets-bot@brightpath.iam.gserviceaccount.com");
  });
});
