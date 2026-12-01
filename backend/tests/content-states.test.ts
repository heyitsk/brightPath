import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "../src/lib/prisma";
import { seedReferenceData } from "../prisma/seed/reference";
import { seedCounsellingBodies } from "../prisma/seed/counselling";
import { call } from "./helpers";
import { cleanup, createStaff, loginAs } from "./admin-helpers";

const emails: string[] = [];
type H = Record<string, string>;
const body = (r: { body: unknown }) => r.body as any;
const fieldPaths = (r: { body: unknown }): string[] => ((r.body as any).error?.fields ?? []).map((f: any) => f.path);

async function wipe() {
  await prisma.faq.deleteMany();
  await prisma.stateCounselling.deleteMany();
  await prisma.countryContent.deleteMany();
  await prisma.closingRank.deleteMany();
  await prisma.nmcNotice.deleteMany();
  await prisma.college.deleteMany();
  await prisma.counsellingBody.deleteMany();
  await prisma.country.deleteMany();
  await prisma.state.deleteMany();
  await prisma.source.deleteMany();
}

let up: { id: string };
let upBody: { id: string };
let mhBody: { id: string };
let src: { id: string };
beforeEach(async () => {
  await wipe();
  await seedReferenceData();
  await seedCounsellingBodies();
  up = await prisma.state.update({ where: { code: "UP" }, data: { isLive: true } });
  upBody = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: "UP-DGME" } });
  mhBody = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: "MH-CET" } });
  src = await prisma.source.create({ data: { kind: "STATE_COUNSELLING", title: "UP NEET UG 2025 notice", url: "https://upneet.gov.in/notice-2025" } });
});
afterAll(async () => {
  await wipe();
  await cleanup(emails);
});

async function as(role: "ADMIN" | "EDITOR" | "COUNSELLOR" = "EDITOR"): Promise<H> {
  const u = await createStaff(role);
  emails.push(u.email);
  return loginAs(u.email);
}

const full = () => ({
  counsellingBodyId: upBody.id,
  seatsRule: "85% of seats in UP government colleges, and **all** private seats.",
  whoCanApply: "Government seats need UP domicile.",
  lastCheckedAt: "2026-11-30",
  steps: [
    { title: "Register and pay the fee", description: "On the DGME UP website." },
    { title: "Fill choices", date: "2026-07-20" },
    { title: "Round 1 result", dateNote: "After the MCC round 1 result" },
  ],
  sources: [{ sourceId: "", checkedAt: "2026-11-30" }],
});
const put = (h: H, json: unknown) => call(`/admin/states/${up.id}/counselling`, { method: "PUT", headers: h, json });
const publish = (h: H) => call(`/admin/states/${up.id}/counselling/publish`, { method: "POST", headers: h });
async function publishUp(h: H) {
  const f = full();
  f.sources[0]!.sourceId = src.id;
  expect((await put(h, f)).status).toBe(200);
  expect((await publish(h)).status).toBe(200);
}

describe("state counselling pages: admin", () => {
  test("empty page first; counsellors read but cannot write; the body must be this state's own", async () => {
    const c = await as("COUNSELLOR");
    const r = await call(`/admin/states/${up.id}/counselling`, { headers: c });
    expect(r.status).toBe(200);
    expect(body(r)).toMatchObject({ state: { code: "UP", isLive: true }, counselling: { status: "DRAFT", steps: [], counsellingBody: null } });
    expect(body(r).missing.map((m: any) => m.field)).toEqual(["counsellingBodyId", "seatsRule", "whoCanApply", "steps", "sources", "lastCheckedAt"]);
    expect((await put(c, { seatsRule: "x" })).status).toBe(403);

    const h = await as();
    const mcc = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: "MCC" } });
    expect(fieldPaths(await put(h, { counsellingBodyId: mhBody.id }))).toEqual(["counsellingBodyId"]);
    expect(fieldPaths(await put(h, { counsellingBodyId: mcc.id }))).toEqual(["counsellingBodyId"]);
    expect((await put(h, { counsellingBodyId: upBody.id })).status).toBe(200);
  });

  test("steps keep their order; dates only as YYYY-MM-DD; HTML refused", async () => {
    const h = await as();
    const bad = await put(h, { steps: [{ title: "" }, { title: "B", description: "<a href=x>x</a>" }] });
    expect(bad.status).toBe(422);
    expect(fieldPaths(bad)).toEqual(["steps[0].title", "steps[1].description"]);
    const badDate = await put(h, { steps: [{ title: "A", date: "20 July" }] }); // refused by the request schema
    expect(badDate.status).toBe(422);
    expect(await prisma.counsellingStep.count()).toBe(0);
    const f = full();
    f.sources[0]!.sourceId = src.id;
    const ok = await put(h, f);
    expect(body(ok).counselling.steps).toEqual([
      { sort: 0, title: "Register and pay the fee", description: "On the DGME UP website.", date: null, dateNote: null },
      { sort: 1, title: "Fill choices", description: null, date: "2026-07-20", dateNote: null },
      { sort: 2, title: "Round 1 result", description: null, date: null, dateNote: "After the MCC round 1 result" },
    ]);
    expect(body(ok).missing).toEqual([]);
  });

  test("publish refused until complete; live page cannot lose its steps; unpublish; audited", async () => {
    const h = await as();
    expect(fieldPaths(await publish(h))).toEqual(["counsellingBodyId", "seatsRule", "whoCanApply", "steps", "sources", "lastCheckedAt"]);
    await publishUp(h);
    expect(fieldPaths(await put(h, { steps: [] }))).toEqual(["steps"]);
    expect(await prisma.counsellingStep.count({ where: { stateId: up.id } })).toBe(3);
    const un = await call(`/admin/states/${up.id}/counselling/unpublish`, { method: "POST", headers: h });
    expect(body(un).counselling.status).toBe("DRAFT");
    expect(await prisma.auditLog.count({ where: { entityId: up.id, action: { startsWith: "state-counselling." } } })).toBe(3); // save, publish, unpublish
    // A body used by a page cannot be deleted.
    expect((await call(`/admin/counselling-bodies/${upBody.id}`, { method: "DELETE", headers: h })).status).toBe(409);
  });
});

describe("state counselling pages: public", () => {
  test("404 until published and live; then the page with steps, sources, FAQs, counts and closing-rank years", async () => {
    const h = await as();
    expect((await call("/counselling/states/uttar-pradesh")).status).toBe(404);
    await publishUp(h);
    await call(`/admin/faqs?scope=STATE&refId=${up.id}`, { method: "PUT", headers: h, json: { items: [{ question: "Do I need domicile?", answer: "For government seats, yes." }] } });
    const college = await prisma.college.create({ data: { kind: "INDIA", slug: "up-live-gmc", name: "UP Live GMC", city: "Lucknow", stateId: up.id, status: "READY", readyAt: new Date(), indiaProfile: { create: {} } } });
    const mcc = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: "MCC" } });
    await prisma.closingRank.create({ data: { collegeId: college.id, counsellingBodyId: mcc.id, year: 2025, quota: "ALL_INDIA", category: "GENERAL", categoryLabel: "UR", round: "ROUND_1", closingRank: 5000, sourceId: src.id, checkedAt: new Date() } });

    const r = await call("/counselling/states/Uttar-Pradesh");
    expect(r.status).toBe(200);
    const b = body(r);
    expect(b.state).toEqual({ slug: "uttar-pradesh", name: "Uttar Pradesh", code: "UP" });
    expect(b.counselling.counsellingBody).toMatchObject({ code: "UP-DGME", website: "https://upneet.gov.in" });
    expect(b.steps).toHaveLength(3);
    expect(b.sources).toEqual([{ title: "UP NEET UG 2025 notice", publisher: null, url: "https://upneet.gov.in/notice-2025", checkedAt: expect.any(String) }]);
    expect(b.faqs).toEqual([{ question: "Do I need domicile?", answer: "For government seats, yes." }]);
    expect(b.liveCollegeCount).toBe(1);
    expect(b.closingRankYears).toEqual([2025]);
    expect(b.meta.disclaimer.key).toBe("NOT_GUARANTEED");
    expect(body(await call("/faqs?scope=STATE&ref=uttar-pradesh")).items).toHaveLength(1);

    await prisma.state.update({ where: { id: up.id }, data: { isLive: false } });
    expect((await call("/counselling/states/uttar-pradesh")).status).toBe(404);
    expect(body(await call("/faqs?scope=STATE&ref=uttar-pradesh")).items).toEqual([]);
  });

  test("GET /counselling/states: states with a page first, with body and counts", async () => {
    const h = await as();
    await publishUp(h);
    const items = body(await call("/counselling/states")).items as any[];
    expect(items[0]).toMatchObject({ slug: "uttar-pradesh", hasPage: true, counsellingBody: { code: "UP-DGME" }, liveCollegeCount: 0 });
    expect(items.filter((i) => i.hasPage)).toHaveLength(1);
    expect(items.find((i) => i.slug === "maharashtra")).toMatchObject({ hasPage: false, counsellingBody: null });
  });
});
