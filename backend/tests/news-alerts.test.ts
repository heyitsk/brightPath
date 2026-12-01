import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
import { PermanentDeliveryError } from "../src/modules/enquiry/delivery/types";
import type { EmailMessage } from "../src/modules/enquiry/delivery/resend";
import { setFetchImplementation } from "../src/modules/news/fetcher";
import { runSource } from "../src/modules/news/ingest";
import { digestEmail, sourceBrokenEmail } from "../src/modules/notify/notify.content";
import { closeNotifyQueue, notifyHooks, notifySourceHealth, type SourceHealthJob } from "../src/modules/notify/notify.queue";
import { DIGEST_PATTERN, newsEmailNotReadyReason, notifyMailer, sendDailyDigest, sendSourceHealthEmail } from "../src/modules/notify/notify.worker";

const savedEnv = { ...env };
const realHooks = { ...notifyHooks };
const realMailer = { ...notifyMailer };
const url = "https://alerts-feed.example/feed/";
let queued: SourceHealthJob[];
let sent: EmailMessage[];

async function wipe() {
  await prisma.newsItem.deleteMany();
  await prisma.newsFetchRun.deleteMany();
  await prisma.newsSource.deleteMany();
  await prisma.auditLog.deleteMany({ where: { action: { startsWith: "news-source" } } });
  await prisma.siteSetting.deleteMany({ where: { key: "news.alertEmails" } });
}
beforeEach(async () => {
  await wipe();
  queued = [];
  sent = [];
  notifyHooks.add = async (data) => {
    queued.push(data);
  };
  notifyMailer.send = async (msg) => {
    sent.push(msg);
    return { id: `email-${sent.length}` };
  };
});
afterEach(() => {
  Object.assign(notifyHooks, realHooks);
  Object.assign(notifyMailer, realMailer);
  Object.assign(env, savedEnv);
});
afterAll(async () => {
  await wipe();
  await closeNotifyQueue();
});

const emailOn = async (to = ["news-desk@brightpath.example"]) => {
  env.RESEND_API_KEY = "re_test";
  env.EMAIL_FROM = "BrightPath <alerts@mbbspathfinder.com>";
  await prisma.siteSetting.create({ data: { key: "news.alertEmails", value: to } });
};
const makeSource = (over: Record<string, unknown> = {}) =>
  prisma.newsSource.create({ data: { slug: `s-${Math.random().toString(36).slice(2, 8)}`, name: "DME Karnataka", siteUrl: "https://dme.example/", kind: "RSS", listUrl: url, isActive: true, ...over } });
const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><item><title>MBBS round 1 counselling</title><link>https://alerts-feed.example/n/1</link></item></channel></rss>`;
const web = (status: number) =>
  setFetchImplementation(async (u) => (u === url ? new Response(status === 200 ? feed : "down", { status, headers: { "content-type": "application/xml" } }) : new Response("", { status: 404 })));

describe("the fetcher queues an alert", () => {
  test("when a source turns BROKEN, and when it comes back from BROKEN; never for DEGRADED", async () => {
    const s = await makeSource({ status: "DEGRADED", consecutiveFailures: 9 });
    web(500);
    await runSource(s.id);
    expect((await prisma.newsSource.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("BROKEN");
    expect(queued.map((q) => [q.sourceId, q.to])).toEqual([[s.id, "BROKEN"]]);

    await runSource(s.id); // still broken: no second alert
    expect(queued).toHaveLength(1);

    web(200);
    await runSource(s.id);
    expect(queued.map((q) => q.to)).toEqual(["BROKEN", "OK"]);

    const d = await makeSource({ status: "DEGRADED", consecutiveFailures: 3 });
    await runSource(d.id); // DEGRADED → OK: audit only, no email
    const ok = await makeSource({ consecutiveFailures: 2 });
    web(500);
    await runSource(ok.id); // OK → DEGRADED: no email
    expect(queued).toHaveLength(2);
  });

  test("a queue outage never fails the fetch", async () => {
    notifyHooks.add = () => Promise.reject(new Error("redis down"));
    const s = await makeSource({ status: "DEGRADED", consecutiveFailures: 9 });
    web(500);
    const r = await runSource(s.id);
    expect(r.outcome).not.toBe("OK");
    expect((await prisma.newsSource.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("BROKEN");
    expect(await notifySourceHealth(s.id, "BROKEN")).toBe(false);
  });
});

describe("sending a source alert", () => {
  test("goes to news.alertEmails with the error, the last good fetch and an admin link, once per change", async () => {
    await emailOn(["a@x.example", "b@x.example"]);
    const s = await makeSource({ status: "BROKEN", lastError: "Server answered 500", lastSuccessAt: new Date("2026-11-30T04:30:00Z") });
    const r = await sendSourceHealthEmail({ sourceId: s.id, to: "BROKEN", at: "2026-12-02T03:00:00.000Z" }, "source-health-x-BROKEN-1");
    expect(r).toEqual({ sent: true, id: "email-1" });
    const m = sent[0]!;
    expect(m.to).toEqual(["a@x.example", "b@x.example"]);
    expect(m.subject).toBe("News source broken: DME Karnataka");
    expect(m.text).toContain("Last error: Server answered 500");
    expect(m.text).toContain("Last good fetch: 30 Nov 2026");
    expect(m.text).toContain(`${env.PUBLIC_SITE_URL}/admin/news/sources/${s.id}`);
    expect(m.idempotencyKey).toBe("news-source-health-x-BROKEN-1");
    expect(m.kind).toBe("news-alert");

    await sendSourceHealthEmail({ sourceId: s.id, to: "OK", at: "2026-12-02T05:00:00.000Z" }, "j2");
    expect(sent[1]!.subject).toBe("News source working again: DME Karnataka");
  });

  test("is skipped, not retried, while email is off; a deleted source is skipped", async () => {
    const s = await makeSource();
    expect(await newsEmailNotReadyReason()).toBe("No addresses in the setting news.alertEmails.");
    expect(await sendSourceHealthEmail({ sourceId: s.id, to: "BROKEN", at: new Date().toISOString() }, "j")).toEqual({ skipped: "No addresses in the setting news.alertEmails." });
    await prisma.siteSetting.create({ data: { key: "news.alertEmails", value: ["a@x.example"] } });
    env.RESEND_API_KEY = null;
    expect(await newsEmailNotReadyReason()).toBe("RESEND_API_KEY is not set on the server.");
    env.RESEND_API_KEY = "re_test";
    env.EMAIL_FROM = "alerts@x.example";
    expect(await sendSourceHealthEmail({ sourceId: crypto.randomUUID(), to: "BROKEN", at: new Date().toISOString() }, "j")).toEqual({ skipped: "The source was deleted." });
    expect(sent).toHaveLength(0);
  });

  test("a refused send stops retrying; a temporary error is retried", async () => {
    await emailOn();
    const s = await makeSource();
    const job = { sourceId: s.id, to: "BROKEN" as const, at: new Date().toISOString() };
    notifyMailer.send = () => Promise.reject(new PermanentDeliveryError("Resend answered 403"));
    await expect(sendSourceHealthEmail(job, "j")).rejects.toMatchObject({ name: "UnrecoverableError" });
    notifyMailer.send = () => Promise.reject(new Error("Resend answered 503"));
    await expect(sendSourceHealthEmail(job, "j")).rejects.toThrow("503");
  });
});

describe("the daily summary", () => {
  test("nothing is sent when nothing waits and every source is fine", async () => {
    await emailOn();
    await makeSource();
    expect(await sendDailyDigest()).toEqual({ skipped: "Nothing waiting and every source is fine." });
    expect(sent).toHaveLength(0);
  });

  test("counts notices waiting and sources needing attention, once per India day", async () => {
    await emailOn();
    const good = await makeSource();
    await makeSource({ name: "DME Assam", status: "BROKEN", lastError: "Layout changed" });
    for (let i = 0; i < 3; i++) await prisma.newsItem.create({ data: { sourceId: good.id, title: `Notice ${i}`, originalUrl: `https://x.example/${i}`, urlHash: `h-${i}-${Math.random()}`, status: "PENDING" } });
    const r = await sendDailyDigest(new Date("2026-12-02T03:30:00Z")); // 9:00 IST
    expect(r).toMatchObject({ sent: true });
    const m = sent[0]!;
    expect(m.subject).toBe("BrightPath news: 3 notices waiting for review, 1 source needs attention");
    expect(m.text).toContain("Waiting for review: 3");
    expect(m.text).toContain("DME Assam (broken): Layout changed");
    expect(m.text).toContain(`${env.PUBLIC_SITE_URL}/admin/news`);
    expect(m.idempotencyKey).toBe("news-digest-2026-12-02");
  });

  test("runs every day at 9:00 India time", () => {
    expect(DIGEST_PATTERN).toEqual({ pattern: "0 9 * * *", tz: "Asia/Kolkata" });
  });
});

describe("email content", () => {
  test("outside text is escaped in the HTML", () => {
    const e = sourceBrokenEmail({ id: "id1", name: "<script>x</script>", siteUrl: null, lastError: 'a "b" & c', lastSuccessAt: null }, new Date());
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("&lt;script&gt;");
    expect(e.html).toContain("&quot;b&quot; &amp; c");
    expect(e.text).toContain("Last good fetch: Never");
  });

  test("only the parts that apply are in the summary", () => {
    const e = digestEmail({ pending: { total: 1, newLast24h: 1, byState: [{ stateName: null, count: 1 }] }, attention: [] }, new Date());
    expect(e.subject).toBe("BrightPath news: 1 notice waiting for review");
    expect(e.text).toContain("Central (MCC, NMC, NTA): 1");
    expect(e.text).not.toContain("Sources needing attention");
  });
});
