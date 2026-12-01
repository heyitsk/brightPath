import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { invalidate } from "../src/lib/cache";
import { prisma } from "../src/lib/prisma";
import { seedReferenceData } from "../prisma/seed/reference";
import { call } from "./helpers";
import { cleanup, createStaff, loginAs } from "./admin-helpers";

const emails: string[] = [];
type H = Record<string, string>;
const body = (r: { body: unknown }) => r.body as any;
const fieldPaths = (r: { body: unknown }): string[] => ((r.body as any).error?.fields ?? []).map((f: any) => f.path);

async function wipe() {
  await prisma.faq.deleteMany();
  await prisma.countryContentSource.deleteMany();
  await prisma.countryContent.deleteMany();
  await prisma.nmcNotice.deleteMany();
  await prisma.closingRank.deleteMany();
  await prisma.college.deleteMany();
  await prisma.fxRate.deleteMany();
  await prisma.siteSetting.deleteMany({ where: { key: { startsWith: "home." } } });
  await prisma.country.deleteMany();
  await prisma.counsellingBody.deleteMany();
  await prisma.state.deleteMany();
  await prisma.source.deleteMany();
  await invalidate("site");
}

let russia: { id: string; slug: string };
let georgia: { id: string; slug: string };
let src: { id: string };
beforeEach(async () => {
  await wipe();
  await seedReferenceData();
  russia = await prisma.country.update({ where: { slug: "russia" }, data: { status: "LIVE" } });
  georgia = await prisma.country.update({ where: { slug: "georgia" }, data: { status: "COMING_SOON" } });
  src = await prisma.source.create({ data: { kind: "NMC", title: "NMC FMGL 2021", url: "https://www.nmc.org.in/fmgl-2021" } });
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
  intro: "Russia has **many** state medical universities.",
  whyStudy: ["Long history of medical teaching", "Fees lower than Indian private colleges"],
  recognitionExplainer: "Check the [NMC 2021 rules](https://www.nmc.org.in).",
  recognitionRules: [{ strong: "54 months of study", rest: "plus a 12-month internship in the same college." }],
  admissionSteps: ["NEET UG qualified", "50% in PCB (40% reserved)"],
  cautions: ["Winters are long"],
  costRows: [{ label: "Tuition", perYearInr: { min: 300000, max: 600000 }, wholeCourseInr: { min: 1800000, max: 3600000 } }],
  typicalFeeMinInr: 2000000, typicalFeeMaxInr: 4000000,
  intakeMonths: [9, 2, 9], currency: "rub",
  lastCheckedAt: "2026-11-30",
  sources: [{ sourceId: "", checkedAt: "2026-11-30" }],
});
const put = (h: H, id: string, json: unknown) => call(`/admin/countries/${id}/content`, { method: "PUT", headers: h, json });
const publish = (h: H, id: string) => call(`/admin/countries/${id}/content/publish`, { method: "POST", headers: h });

async function liveCollege(name: string, countryId: string) {
  return prisma.college.create({ data: { kind: "ABROAD", slug: name.toLowerCase().replace(/\s+/g, "-"), name, city: "Kazan", countryId, status: "READY", readyAt: new Date() } });
}

describe("country pages: admin", () => {
  test("empty page before anything is written; counsellors read, cannot write", async () => {
    const c = await as("COUNSELLOR");
    const r = await call(`/admin/countries/${russia.id}/content`, { headers: c });
    expect(r.status).toBe(200);
    expect(body(r)).toMatchObject({ country: { slug: "russia", status: "LIVE" }, content: { status: "DRAFT", intro: null, whyStudy: [] }, faqs: [] });
    expect(body(r).missing.map((m: any) => m.field)).toEqual(["intro", "whyStudy", "recognitionExplainer", "sources", "lastCheckedAt"]);
    expect((await put(c, russia.id, { intro: "x" })).status).toBe(403);
  });

  test("save draft, publish refused until complete, publish, live page cannot become incomplete, unpublish", async () => {
    const h = await as();
    const d = await put(h, russia.id, { intro: "Draft intro", whyStudy: ["One"] });
    expect(d.status).toBe(200);
    expect(body(d).content).toMatchObject({ status: "DRAFT", intro: "Draft intro", whyStudy: ["One"] });

    const early = await publish(h, russia.id);
    expect(early.status).toBe(422);
    expect(fieldPaths(early)).toEqual(["recognitionExplainer", "sources", "lastCheckedAt"]);

    const f = full();
    f.sources[0]!.sourceId = src.id;
    const saved = await put(h, russia.id, f);
    expect(saved.status).toBe(200);
    expect(body(saved).content).toMatchObject({ intakeMonths: [2, 9], currency: "RUB", typicalFeeRange: { minInr: 2000000, maxInr: 4000000 }, sources: [{ title: "NMC FMGL 2021" }] });
    expect(body(saved).missing).toEqual([]);

    const p = await publish(h, russia.id);
    expect(p.status).toBe(200);
    expect(body(p).content.status).toBe("PUBLISHED");
    expect(body(p).content.publishedAt).toBeString();

    const breaking = await put(h, russia.id, { intro: "", sources: [] });
    expect(breaking.status).toBe(422);
    expect(fieldPaths(breaking).sort()).toEqual(["intro", "sources"]);
    expect((await prisma.countryContent.findUniqueOrThrow({ where: { countryId: russia.id } })).intro).toContain("Russia");

    const un = await call(`/admin/countries/${russia.id}/content/unpublish`, { method: "POST", headers: h });
    expect(body(un).content.status).toBe("DRAFT");
    expect(await prisma.auditLog.count({ where: { entityId: russia.id, action: { startsWith: "country-content." } } })).toBe(4); // 2 saves, publish, unpublish (the refused save wrote nothing)
  });

  test("HTML is refused with the field named; bad values are listed together", async () => {
    const h = await as();
    const r = await put(h, russia.id, {
      intro: "Hello <script>alert(1)</script>", whyStudy: ["ok", "<b>bold</b>"], costRows: [{ label: "Tuition", perYearInr: { min: 5, max: 1 }, wholeCourseInr: { min: 1, max: 2 } }],
      typicalFeeMinInr: 10, typicalFeeMaxInr: 5, heroImageUrl: "http://insecure.example/x.jpg", sources: [{ sourceId: "0193b2c0-0000-7000-8000-000000000000", checkedAt: "2999-01-01" }],
    });
    expect(r.status).toBe(422);
    expect(fieldPaths(r).sort()).toEqual(["costRows[0].perYearInr", "heroImageUrl", "intro", "sources[0].checkedAt", "sources[0].sourceId", "typicalFeeMaxInr", "whyStudy[1]"].sort());
  });
});

describe("country pages: public", () => {
  async function publishRussia(h: H) {
    const f = full();
    f.sources[0]!.sourceId = src.id;
    await put(h, russia.id, f);
    expect((await publish(h, russia.id)).status).toBe(200);
  }

  test("404 until published and live; then the page with FAQs, sources, fx and the disclaimer", async () => {
    const h = await as();
    expect((await call("/countries/russia")).status).toBe(404);
    await publishRussia(h);
    await prisma.fxRate.create({ data: { currency: "RUB", rateToInr: 1.05, asOf: new Date("2026-11-30") } });
    await call(`/admin/faqs?scope=COUNTRY&refId=${russia.id}`, { method: "PUT", headers: h, json: { items: [{ question: "Is it safe?", answer: "Mostly." }, { question: "Hidden?", answer: "Yes", isPublished: false }] } });
    await prisma.nmcNotice.create({ data: { title: "Advisory", url: "https://nmc.org.in/a", publishedAt: new Date("2026-10-01"), severity: "ADVISORY", scope: "COUNTRY", countryId: russia.id, checkedAt: new Date() } });
    await liveCollege("Kazan Live University", russia.id);

    const r = await call("/countries/RUSSIA");
    expect(r.status).toBe(200);
    const b = body(r);
    expect(b.country).toMatchObject({ slug: "russia", name: "Russia" });
    expect(b.content).toMatchObject({ intro: expect.stringContaining("**many**"), costRows: [{ label: "Tuition" }], recognitionRules: [{ strong: "54 months of study" }] });
    expect(b.content.status).toBeUndefined();
    expect(b.sources).toEqual([{ title: "NMC FMGL 2021", publisher: null, url: "https://www.nmc.org.in/fmgl-2021", checkedAt: expect.any(String) }]);
    expect(b.faqs).toEqual([{ question: "Is it safe?", answer: "Mostly." }]);
    expect(b.fx).toEqual({ currency: "RUB", rateToInr: 1.05, asOf: "2026-11-30" });
    expect(b.nmcNotices).toHaveLength(1);
    expect(b.nmcAlert).toBe(false); // an advisory, not a warning
    expect(b.liveCollegeCount).toBe(1);
    expect(b.meta.disclaimer.key).toBe("FOREIGN_COLLEGES_NMC");
    expect(r.headers.get("etag")).toBeTruthy();

    await prisma.country.update({ where: { id: russia.id }, data: { status: "COMING_SOON" } });
    expect((await call("/countries/russia")).status).toBe(404);
  });

  test("GET /countries: live first, counts, page flag, NMC warning flag", async () => {
    const h = await as();
    await publishRussia(h);
    const k = await liveCollege("Kazan Live University", russia.id);
    await prisma.college.create({ data: { kind: "ABROAD", slug: "kazan-draft", name: "Kazan Draft", city: "Kazan", countryId: russia.id } });
    await prisma.nmcNotice.create({ data: { title: "Warning", url: "https://nmc.org.in/w", publishedAt: new Date(), severity: "WARNING", scope: "COLLEGE", collegeId: k.id, checkedAt: new Date() } });
    const items = body(await call("/countries")).items as any[];
    const statuses = items.map((i) => i.status);
    expect(statuses.indexOf("COMING_SOON")).toBeGreaterThan(statuses.lastIndexOf("LIVE"));
    expect(items.find((i) => i.slug === "russia")).toMatchObject({ liveCollegeCount: 1, hasPage: true, nmcAlert: true });
    expect(items.find((i) => i.slug === "georgia")).toMatchObject({ status: "COMING_SOON", liveCollegeCount: 0, hasPage: false });
  });
});

describe("FAQs", () => {
  test("scope and refId rules; order kept; public by slug", async () => {
    const h = await as();
    expect(fieldPaths(await call(`/admin/faqs?scope=COUNTRY`, { method: "PUT", headers: h, json: { items: [] } }))).toEqual(["refId"]);
    expect(fieldPaths(await call(`/admin/faqs?scope=GLOBAL&refId=${russia.id}`, { method: "PUT", headers: h, json: { items: [] } }))).toEqual(["refId"]);
    expect((await call(`/admin/faqs?scope=COUNTRY&refId=0193b2c0-0000-7000-8000-000000000000`, { method: "PUT", headers: h, json: { items: [] } })).status).toBe(404);
    expect(fieldPaths(await call(`/admin/faqs?scope=GLOBAL`, { method: "PUT", headers: h, json: { items: [{ question: "Q", answer: "<i>x</i>" }] } }))).toEqual(["items[0].answer"]);

    const g = await call(`/admin/faqs?scope=GLOBAL`, { method: "PUT", headers: h, json: { items: [{ question: "First?", answer: "A" }, { question: "Second?", answer: "B" }] } });
    expect(g.status).toBe(200);
    expect(body(g).items.map((i: any) => [i.question, i.sort])).toEqual([["First?", 0], ["Second?", 1]]);
    expect(body(await call("/faqs?scope=GLOBAL")).items.map((i: any) => i.question)).toEqual(["First?", "Second?"]);

    await call(`/admin/faqs?scope=COUNTRY&refId=${russia.id}`, { method: "PUT", headers: h, json: { items: [{ question: "Russia?", answer: "Yes" }] } });
    expect(body(await call("/faqs?scope=COUNTRY&ref=russia")).items).toEqual([]); // page not published yet
    expect((await call("/faqs?scope=COUNTRY")).status).toBe(422);
    const c = await as("COUNSELLOR");
    expect(body(await call(`/admin/faqs?scope=COUNTRY&refId=${russia.id}`, { headers: c })).items).toHaveLength(1);
    expect((await call(`/admin/faqs?scope=GLOBAL`, { method: "PUT", headers: c, json: { items: [] } })).status).toBe(403);
  });
});

describe("featured countries and colleges", () => {
  test("only an admin edits; each slug must qualify; cards on /site/config; a college that goes offline drops out", async () => {
    const editor = await as("EDITOR");
    expect((await call("/admin/site/homepage", { method: "PATCH", headers: editor, json: { featuredCountries: ["russia"] } })).status).toBe(403);
    const h = await as("ADMIN");
    const k = await liveCollege("Kazan Live University", russia.id);
    await prisma.college.create({ data: { kind: "ABROAD", slug: "kazan-draft", name: "Kazan Draft", city: "Kazan", countryId: russia.id } });

    const bad = await call("/admin/site/homepage", { method: "PATCH", headers: h, json: { featuredCountries: ["russia", "georgia", "atlantis", "russia"], featuredColleges: ["kazan-draft"] } });
    expect(bad.status).toBe(422);
    expect(fieldPaths(bad).sort()).toEqual(["featuredColleges[0]", "featuredCountries[1]", "featuredCountries[2]", "featuredCountries[3]"]);

    const ok = await call("/admin/site/homepage", { method: "PATCH", headers: h, json: { featuredCountries: ["Russia"], featuredColleges: [k.slug] } });
    expect(ok.status).toBe(200);
    expect(body(ok)).toMatchObject({ featuredCountries: [{ slug: "russia", name: "Russia", stale: false }], featuredColleges: [{ slug: k.slug, stale: false }] });

    const cfg = body(await call("/site/config"));
    expect(cfg.featured.countries).toEqual([{ slug: "russia", name: "Russia", isoCode: "RU", liveCollegeCount: 1 }]);
    expect(cfg.featured.colleges.map((c: any) => c.slug)).toEqual([k.slug]);

    await prisma.college.update({ where: { id: k.id }, data: { status: "DRAFT", readyAt: null } });
    expect(body(await call("/site/config")).featured.colleges).toEqual([]);
    expect(body(await call("/admin/site/homepage", { headers: h })).featuredColleges).toEqual([{ slug: k.slug, name: "Kazan Live University", stale: true }]);
  });
});
