import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
import { deliveryAdapters, realDeliveryAdapters } from "../src/modules/enquiry/delivery";
import { createFakeAdapter, type FakeAdapter } from "../src/modules/enquiry/delivery/fake";
import { forgetGoogleToken, googleSheetsAdapter } from "../src/modules/enquiry/delivery/google-sheets";
import { http } from "../src/modules/enquiry/delivery/types";
import { applyRetention, retentionCutoff } from "../src/modules/enquiry/enquiry.anonymise";
import { closeEnquiryQueue, deliveryJobId, enquiryQueue, enquiryQueueHooks, eraseJobId } from "../src/modules/enquiry/enquiry.queue";
import { eraseSheetRow } from "../src/modules/enquiry/enquiry.worker";
import { cleanup, createStaff, loginAs } from "./admin-helpers";
import { call } from "./helpers";

const emails: string[] = [];
const realHooks = { ...enquiryQueueHooks };
const realFetch = http.fetch;
const savedEnv = { ...env };
let sheet: FakeAdapter;
let mail: FakeAdapter;

async function wipe() {
  await prisma.enquiry.deleteMany();
  await prisma.auditLog.deleteMany({ where: { action: { startsWith: "enquiry" } } });
  await prisma.siteSetting.deleteMany({ where: { key: { in: ["enquiry.retentionMonths", "enquiry.alertEmails"] } } });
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
  Object.assign(enquiryQueueHooks, realHooks);
  Object.assign(env, savedEnv);
  http.fetch = realFetch;
  forgetGoogleToken();
});
afterAll(async () => {
  await wipe();
  await cleanup(emails);
  await closeEnquiryQueue();
});

async function as(role: "ADMIN" | "EDITOR" | "COUNSELLOR") {
  const u = await createStaff(role);
  emails.push(u.email);
  return { h: await loginAs(u.email), user: u.user };
}
const get = async (path: string, h: Record<string, string>) => (await call(path, { headers: h })).body as any;
const post = (path: string, h: Record<string, string>, json?: unknown) => call(path, { method: "POST", headers: h, json });

let seq = 0;
async function makeEnquiry(over: Record<string, unknown> = {}, opts: { daysAgo?: number; phone?: string; sheet?: "SENT" | "PENDING" | "FAILED"; email?: "SENT" | "PENDING" | "FAILED" } = {}) {
  seq++;
  const createdAt = new Date(Date.now() - (opts.daysAgo ?? 0) * 86_400_000 - seq * 1000);
  return prisma.enquiry.create({
    data: {
      name: `Student ${seq}`,
      phoneE164: opts.phone ?? `+9197${String(seq).padStart(8, "0")}`,
      city: "Pune",
      message: "Please call after 6",
      source: "PREDICTOR",
      consent: true,
      consentTextVersion: 0,
      consentAt: createdAt,
      createdAt,
      pageUrl: "/neet-rank-predictor",
      ipHash: "iphash",
      userAgent: "Mozilla/5.0",
      context: {
        score: 600,
        category: "OBC",
        rank: { year: 2024, outcome: "OK", allIndiaRank: { from: 15, to: 44 }, categoryRank: { from: 6, to: 15 }, approximate: false, qualified: true },
        searchText: "cheap colleges near my home",
      },
      deliveries: {
        create: [
          { channel: "GOOGLE_SHEET", status: opts.sheet ?? "SENT", attempts: opts.sheet === "PENDING" ? 0 : 1, createdAt },
          { channel: "EMAIL", status: opts.email ?? "SENT", attempts: opts.email === "PENDING" ? 0 : 1, lastError: opts.email === "FAILED" ? "Resend answered 403" : null, createdAt },
        ],
      },
      ...over,
    },
  });
}

describe("access", () => {
  test("counsellors and admins work enquiries; editors and anonymous callers do not; anonymising is admin only", async () => {
    const e = await makeEnquiry();
    expect((await call("/admin/enquiries")).status).toBe(401);
    const editor = await as("EDITOR");
    for (const path of ["/admin/enquiries", "/admin/enquiries/stats", `/admin/enquiries/${e.id}`, "/admin/enquiry-deliveries"]) {
      expect((await call(path, { headers: editor.h })).status).toBe(403);
    }
    expect((await post(`/admin/enquiries/${e.id}/notes`, editor.h, { body: "hi" })).status).toBe(403);
    for (const role of ["COUNSELLOR", "ADMIN"] as const) {
      const { h } = await as(role);
      expect((await call("/admin/enquiries", { headers: h })).status).toBe(200);
      expect((await call(`/admin/enquiries/${e.id}`, { headers: h })).status).toBe(200);
      expect((await call("/admin/enquiries/stats", { headers: h })).status).toBe(200);
    }
    const counsellor = await as("COUNSELLOR");
    expect((await post(`/admin/enquiries/${e.id}/anonymise`, counsellor.h)).status).toBe(403);
    const { "x-bp-admin": _x, ...noHeader } = counsellor.h;
    expect((await post(`/admin/enquiries/${e.id}/notes`, noHeader, { body: "hi" })).status).toBe(403);
  });
});

describe("staff options", () => {
  test("counsellors and admins get active staff (id, name, role) for the assignee dropdown; editors do not", async () => {
    const counsellor = await as("COUNSELLOR");
    const admin = await as("ADMIN");
    const editor = await as("EDITOR");
    const gone = await createStaff("COUNSELLOR", { isActive: false });
    emails.push(gone.email);
    for (const h of [counsellor.h, admin.h]) {
      const res = await call("/admin/staff-options", { headers: h });
      expect(res.status).toBe(200);
      const items = (res.body as any).items as { id: string; name: string; role: string }[];
      expect(items).toContainEqual({ id: counsellor.user.id, name: counsellor.user.name, role: "COUNSELLOR" });
      expect(items).toContainEqual({ id: editor.user.id, name: editor.user.name, role: "EDITOR" });
      expect(items.some((i) => i.id === gone.user.id)).toBe(false);
      for (const i of items) expect(Object.keys(i).sort()).toEqual(["id", "name", "role"]);
    }
    expect((await call("/admin/staff-options", { headers: editor.h })).status).toBe(403);
    expect((await call("/admin/staff-options")).status).toBe(401);
  });
});

describe("the list", () => {
  test("newest first, masked phone, rank in one line, delivery badges and counts per status", async () => {
    const { h } = await as("COUNSELLOR");
    const older = await makeEnquiry({}, { daysAgo: 2 });
    const newer = await makeEnquiry({ status: "CONTACTED" }, { email: "FAILED" });
    const body = await get("/admin/enquiries", h);
    expect(body.items.map((i: any) => i.id)).toEqual([newer.id, older.id]);
    const row = body.items[0];
    expect(row.phoneMasked).toMatch(/^\+91 97xxxxx\d{3}$/);
    expect(row).not.toHaveProperty("phone");
    expect(row.rankSummary).toContain("AIR 15 to 44 (NEET 2024)");
    expect(row.deliveries).toEqual([
      { channel: "GOOGLE_SHEET", status: "SENT" },
      { channel: "EMAIL", status: "FAILED" },
    ]);
    expect(body.counts).toMatchObject({ NEW: 1, CONTACTED: 1, SPAM: 0 });
    const contacted = await get("/admin/enquiries?status=CONTACTED", h);
    expect(contacted.items.map((i: any) => i.id)).toEqual([newer.id]);
    expect(contacted.counts.NEW).toBe(1); // tab labels ignore the status filter
  });

  test("filters: assignee, source, repeats, failed delivery, dates, name and phone digits", async () => {
    const { h, user } = await as("COUNSELLOR");
    const mine = await makeEnquiry({ assignedToId: user.id, name: "Riya Sharma", source: "CONTACT" }, { phone: "+919812345678" });
    const repeat = await makeEnquiry({ isRepeat: true }, { email: "FAILED", daysAgo: 10 });
    const ids = async (qs: string) => (await get(`/admin/enquiries?${qs}`, h)).items.map((i: any) => i.id);

    expect(await ids("assignee=me")).toEqual([mine.id]);
    expect(await ids("assignee=none")).toEqual([repeat.id]);
    expect(await ids("source=CONTACT")).toEqual([mine.id]);
    expect(await ids("isRepeat=true")).toEqual([repeat.id]);
    expect(await ids("deliveryFailed=true")).toEqual([repeat.id]);
    const fiveDaysAgo = new Date(Date.now() - 5 * 86_400_000).toISOString();
    expect(await ids(`from=${fiveDaysAgo}`)).toEqual([mine.id]);
    expect(await ids(`to=${fiveDaysAgo}`)).toEqual([repeat.id]);
    expect(await ids("q=riya")).toEqual([mine.id]);
    expect(await ids("q=5678")).toEqual([mine.id]);
    expect(await ids(`q=${encodeURIComponent("98123 45678")}`)).toEqual([mine.id]);
    const short = await call("/admin/enquiries?q=567", { headers: h });
    expect(short.status).toBe(422);
    expect((short.body as any).error.fields[0].path).toBe("q");
  });

  test("pages with a cursor that does not repeat or skip rows", async () => {
    const { h } = await as("COUNSELLOR");
    for (let i = 0; i < 5; i++) await makeEnquiry();
    const p1 = await get("/admin/enquiries?limit=2", h);
    const p2 = await get(`/admin/enquiries?limit=2&cursor=${p1.nextCursor}`, h);
    const p3 = await get(`/admin/enquiries?limit=2&cursor=${p2.nextCursor}`, h);
    const all = [...p1.items, ...p2.items, ...p3.items].map((i: any) => i.id);
    expect(new Set(all).size).toBe(5);
    expect(p3.nextCursor).toBeNull();
    expect((await call("/admin/enquiries?cursor=nonsense", { headers: h })).status).toBe(422);
  });
});

describe("one enquiry", () => {
  test("shows everything, lists the same phone's other enquiries, and audits the view", async () => {
    const { h, user } = await as("COUNSELLOR");
    const first = await makeEnquiry({}, { phone: "+919800000001", daysAgo: 3 });
    const second = await makeEnquiry({ isRepeat: true, repeatOfId: first.id }, { phone: "+919800000001" });
    const { enquiry } = await get(`/admin/enquiries/${second.id}`, h);
    expect(enquiry.phone).toBe("+919800000001");
    expect(enquiry.message).toBe("Please call after 6");
    expect(enquiry.context.score).toBe(600);
    expect(enquiry.repeatOfId).toBe(first.id);
    expect(enquiry.samePhone.map((s: any) => s.id)).toEqual([first.id]);
    expect(enquiry.deliveries).toHaveLength(2);
    expect(enquiry.consent.textVersion).toBe(0);
    const views = await prisma.auditLog.findMany({ where: { action: "enquiry.view", entityId: second.id } });
    expect(views).toHaveLength(1);
    expect(views[0]!.actorId).toBe(user.id);
    expect((await call(`/admin/enquiries/${crypto.randomUUID()}`, { headers: h })).status).toBe(404);
  });

  test("status and assignee change, an inactive assignee is refused, and changes are audited", async () => {
    const { h } = await as("COUNSELLOR");
    const other = await createStaff("COUNSELLOR");
    const gone = await createStaff("COUNSELLOR", { isActive: false });
    emails.push(other.email, gone.email);
    const e = await makeEnquiry();
    const res = await call(`/admin/enquiries/${e.id}`, { method: "PATCH", headers: h, json: { status: "CALLBACK_SCHEDULED", assignedToId: other.user.id } });
    expect(res.status).toBe(200);
    expect((res.body as any).enquiry).toMatchObject({ status: "CALLBACK_SCHEDULED", assignedTo: { id: other.user.id, name: "Test COUNSELLOR" } });
    const bad = await call(`/admin/enquiries/${e.id}`, { method: "PATCH", headers: h, json: { assignedToId: gone.user.id } });
    expect(bad.status).toBe(422);
    expect((await call(`/admin/enquiries/${e.id}`, { method: "PATCH", headers: h, json: { assignedToId: null } })).status).toBe(200);
    expect((await call(`/admin/enquiries/${e.id}`, { method: "PATCH", headers: h, json: {} })).status).toBe(422);
    const log = await prisma.auditLog.findMany({ where: { action: "enquiry.update", entityId: e.id }, orderBy: { at: "asc" } });
    expect(log).toHaveLength(2);
    expect(log[0]!.before).toEqual({ status: "NEW", assignedToId: null });
  });

  test("notes are added newest first with their author; empty is refused", async () => {
    const { h, user } = await as("COUNSELLOR");
    const e = await makeEnquiry();
    const a = await post(`/admin/enquiries/${e.id}/notes`, h, { body: "  Called, no answer  " });
    expect(a.status).toBe(201);
    expect((a.body as any).note).toMatchObject({ body: "Called, no answer", author: { id: user.id } });
    await post(`/admin/enquiries/${e.id}/notes`, h, { body: "Call back Monday" });
    const { enquiry } = await get(`/admin/enquiries/${e.id}`, h);
    expect(enquiry.notes.map((n: any) => n.body)).toEqual(["Call back Monday", "Called, no answer"]);
    expect((await post(`/admin/enquiries/${e.id}/notes`, h, { body: "   " })).status).toBe(422);
    expect((await post(`/admin/enquiries/${e.id}/notes`, h, { body: "x".repeat(2001) })).status).toBe(422);
    const log = await prisma.auditLog.findFirst({ where: { action: "enquiry.note", entityId: e.id } });
    expect(JSON.stringify(log?.after)).not.toContain("Called"); // the text is not copied into the log
  });
});

describe("stats", () => {
  test("NEW counts, failed deliveries and whether each channel is set up", async () => {
    const { h } = await as("COUNSELLOR");
    await makeEnquiry();
    await makeEnquiry({}, { daysAgo: 3, email: "FAILED" });
    await makeEnquiry({ status: "SPAM" });
    mail.notReady = "RESEND_API_KEY is not set on the server.";
    const s = await get("/admin/enquiries/stats", h);
    expect(s).toMatchObject({ new: 2, newLast24h: 1, failedDeliveries: 1 });
    expect(s.byStatus).toMatchObject({ NEW: 2, SPAM: 1, CONTACTED: 0 });
    expect(s.channels).toEqual([
      { channel: "GOOGLE_SHEET", ready: true, reason: null },
      { channel: "EMAIL", ready: false, reason: "RESEND_API_KEY is not set on the server." },
    ]);
  });
});

describe("failed deliveries", () => {
  test("listed with the provider's answer; one retry resets and queues it; a sent one cannot be retried", async () => {
    const { h } = await as("COUNSELLOR");
    const e = await makeEnquiry({}, { email: "FAILED" });
    const list = await get("/admin/enquiry-deliveries", h);
    expect(list.items).toHaveLength(1);
    const d = list.items[0];
    expect(d).toMatchObject({ channel: "EMAIL", status: "FAILED", lastError: "Resend answered 403", enquiry: { id: e.id } });

    const res = await post(`/admin/enquiry-deliveries/${d.id}/retry`, h);
    expect(res.status).toBe(200);
    expect((res.body as any).queued).toBe(true);
    expect(await prisma.enquiryDelivery.findUnique({ where: { id: d.id } })).toMatchObject({ status: "PENDING", attempts: 0, lastError: null });
    expect(await enquiryQueue().getJob(deliveryJobId(e.id, "EMAIL"))).toBeTruthy();
    expect((await get("/admin/enquiry-deliveries", h)).items).toHaveLength(0);

    const sent = await prisma.enquiryDelivery.findFirstOrThrow({ where: { enquiryId: e.id, channel: "GOOGLE_SHEET" } });
    expect((await post(`/admin/enquiry-deliveries/${sent.id}/retry`, h)).status).toBe(409);
    expect(await prisma.auditLog.count({ where: { action: "enquiry-delivery.retry", entityId: d.id } })).toBe(1);
  });

  test("retry-failed sends every failed delivery again", async () => {
    const { h } = await as("COUNSELLOR");
    await makeEnquiry({}, { email: "FAILED" });
    await makeEnquiry({}, { email: "FAILED", sheet: "FAILED" });
    const res = await post("/admin/enquiry-deliveries/retry-failed", h);
    expect(res.body).toEqual({ retried: 3, queued: true });
    expect(await prisma.enquiryDelivery.count({ where: { status: "FAILED" } })).toBe(0);
    expect((await post("/admin/enquiry-deliveries/retry-failed", h)).body).toEqual({ retried: 0, queued: true });
  });
});

describe("anonymising", () => {
  test("clears the student from every enquiry with that phone, keeps the counts, and queues the Sheet clean-up", async () => {
    const { h } = await as("ADMIN");
    const phone = "+919811112222";
    const a = await makeEnquiry({ status: "CONTACTED" }, { phone, daysAgo: 5 });
    const b = await makeEnquiry({}, { phone, sheet: "PENDING", email: "PENDING" });
    const other = await makeEnquiry();
    await prisma.enquiryNote.create({ data: { enquiryId: a.id, body: "Father's number is 98xxxx" } });

    const res = await post(`/admin/enquiries/${b.id}/anonymise`, h);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ anonymised: 2, sheetRows: { queued: 1, notQueued: 0 } }); // only a reached the Sheet

    const after = await prisma.enquiry.findUniqueOrThrow({ where: { id: a.id } });
    expect(after).toMatchObject({ name: "Anonymised", phoneE164: null, city: null, message: null, ipHash: null, userAgent: null, pageUrl: null, status: "CONTACTED", source: "PREDICTOR" });
    expect(after.anonymisedAt).toBeInstanceOf(Date);
    expect(after.context).not.toHaveProperty("searchText");
    expect((after.context as any).score).toBe(600);
    expect(await prisma.enquiryNote.count({ where: { enquiryId: a.id } })).toBe(0);
    expect(await prisma.enquiryDelivery.findMany({ where: { enquiryId: b.id }, select: { status: true, lastError: true } })).toEqual([
      { status: "FAILED", lastError: "Not sent: the enquiry was anonymised first." },
      { status: "FAILED", lastError: "Not sent: the enquiry was anonymised first." },
    ]);
    expect((await prisma.enquiry.findUniqueOrThrow({ where: { id: other.id } })).anonymisedAt).toBeNull();
    expect(await enquiryQueue().getJob(eraseJobId(a.id))).toBeTruthy();
    expect(await enquiryQueue().getJob(eraseJobId(b.id))).toBeUndefined();
    expect(await prisma.auditLog.count({ where: { action: "enquiry.anonymise" } })).toBe(2);

    // Anonymised enquiries drop out of failed deliveries, refuse notes, and a second call changes nothing.
    expect((await get("/admin/enquiry-deliveries", h)).items).toHaveLength(0);
    expect((await post(`/admin/enquiries/${a.id}/notes`, h, { body: "hello" })).status).toBe(409);
    expect((await post(`/admin/enquiries/${a.id}/anonymise`, h)).body).toEqual({ anonymised: 0, sheetRows: { queued: 0, notQueued: 0 } });
    expect((await post(`/admin/enquiries/${crypto.randomUUID()}/anonymise`, h)).status).toBe(404);
  });

  test("when the queue does not answer, the answer says which Sheet rows to clear by hand", async () => {
    const { h } = await as("ADMIN");
    const e = await makeEnquiry();
    enquiryQueueHooks.addErasures = () => Promise.reject(new Error("redis down"));
    expect((await post(`/admin/enquiries/${e.id}/anonymise`, h)).body).toEqual({ anonymised: 1, sheetRows: { queued: 0, notQueued: 1 } });
  });

  test("the clean-up job blanks the row through the adapter, and waits while the Sheet is not set up", async () => {
    const e = await makeEnquiry();
    expect(await eraseSheetRow(e.id)).toEqual({ erased: true });
    expect(sheet.erased).toEqual([e.id]);
    sheet.notReady = "GOOGLE_SHEET_ID is not set.";
    await expect(eraseSheetRow(e.id)).rejects.toThrow("Cannot clear the Sheet row yet");
  });

  test("the Google adapter finds the row by enquiry id and blanks it, keeping the id", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const account = { client_email: "bot@x.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
    env.GOOGLE_SERVICE_ACCOUNT_JSON_B64 = Buffer.from(JSON.stringify(account)).toString("base64");
    env.GOOGLE_SHEET_ID = "sheet123";
    env.GOOGLE_SHEET_TAB = "Enquiries";
    const puts: Array<{ url: string; body: any }> = [];
    http.fetch = async (url, init = {}) => {
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
      if (url.startsWith("https://oauth2")) return json({ access_token: "t", expires_in: 3600 });
      if (init.method === "PUT") {
        puts.push({ url, body: JSON.parse(init.body as string) });
        return json({});
      }
      return json({ values: [["Enquiry id", "id-1", "id-2", "id-3"]] });
    };
    expect(await googleSheetsAdapter.erase!("id-2")).toEqual({ erased: true });
    expect(decodeURIComponent(puts[0]!.url)).toContain("'Enquiries'!A3?valueInputOption=RAW");
    const row = puts[0]!.body.values[0];
    expect(row[0]).toBe("id-2");
    expect(row[2]).toBe("Anonymised");
    expect(row.filter((c: string) => c !== "")).toEqual(["id-2", "Anonymised"]);
    expect(await googleSheetsAdapter.erase!("not-there")).toEqual({ erased: false });
    expect(puts).toHaveLength(1);
  });
});

describe("retention", () => {
  test("anonymises enquiries older than the setting (24 months by default) with one summary audit entry", async () => {
    const old = await makeEnquiry({}, { daysAgo: 25 * 31 });
    const recent = await makeEnquiry({}, { daysAgo: 23 * 30 });
    const r = await applyRetention();
    expect(r.anonymised).toBe(1);
    expect((await prisma.enquiry.findUniqueOrThrow({ where: { id: old.id } })).anonymisedAt).toBeInstanceOf(Date);
    expect((await prisma.enquiry.findUniqueOrThrow({ where: { id: recent.id } })).anonymisedAt).toBeNull();
    const log = await prisma.auditLog.findMany({ where: { action: "enquiry.retention" } });
    expect(log).toHaveLength(1);
    expect(log[0]!.after).toEqual({ count: 1 });
    expect((await applyRetention()).anonymised).toBe(0);
  });

  test("the cut-off follows the setting", async () => {
    await prisma.siteSetting.create({ data: { key: "enquiry.retentionMonths", value: 6 } });
    const now = new Date("2026-12-02T00:00:00Z");
    expect((await retentionCutoff(now)).toISOString()).toBe("2026-06-02T00:00:00.000Z");
    const e = await makeEnquiry({}, { daysAgo: 200 });
    expect((await applyRetention()).anonymised).toBe(1);
    expect((await prisma.enquiry.findUniqueOrThrow({ where: { id: e.id } })).name).toBe("Anonymised");
  });
});
