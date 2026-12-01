import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "../src/lib/prisma";
import { seedReferenceData } from "../prisma/seed/reference";
import { seedCounsellingBodies } from "../prisma/seed/counselling";
import { call } from "./helpers";

const body = (r: { body: unknown }) => r.body as any;

async function wipe() {
  await prisma.faq.deleteMany();
  await prisma.contentPage.deleteMany();
  await prisma.stateCounselling.deleteMany();
  await prisma.countryContent.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.newsSource.deleteMany();
  await prisma.closingRank.deleteMany();
  await prisma.nmcNotice.deleteMany();
  await prisma.college.deleteMany();
  await prisma.counsellingBody.deleteMany();
  await prisma.country.deleteMany();
  await prisma.state.deleteMany();
  await prisma.source.deleteMany();
}
beforeEach(async () => {
  await wipe();
  await seedReferenceData();
  await seedCounsellingBodies();
});
afterAll(wipe);

const ready = { status: "READY" as const, readyAt: new Date() };

async function fixture() {
  const ru = await prisma.country.update({ where: { slug: "russia" }, data: { status: "LIVE", sortOrder: 1 } });
  const kz = await prisma.country.update({ where: { slug: "kazakhstan" }, data: { status: "LIVE", sortOrder: 2 } });
  await prisma.country.update({ where: { slug: "georgia" }, data: { status: "LIVE", sortOrder: 3 } }); // live but nothing to open
  await prisma.country.update({ where: { slug: "nepal" }, data: { status: "COMING_SOON" } });
  await prisma.countryContent.create({ data: { countryId: kz.id, status: "PUBLISHED", publishedAt: new Date() } });
  for (let i = 0; i < 10; i++) {
    await prisma.college.create({ data: { kind: "ABROAD", slug: `ru-college-${String(i).padStart(2, "0")}`, name: `RU College ${String(i).padStart(2, "0")}`, city: "Kazan", countryId: ru.id, ...ready } });
  }
  await prisma.college.create({ data: { kind: "ABROAD", slug: "ru-draft", name: "AAA Draft", city: "Kazan", countryId: ru.id } });
  const k = await prisma.college.findFirstOrThrow({ where: { slug: "ru-college-00" } });
  await prisma.nmcNotice.create({ data: { title: "Warning", url: "https://nmc.org.in/w", publishedAt: new Date(), severity: "WARNING", scope: "COLLEGE", collegeId: k.id, checkedAt: new Date() } });

  const up = await prisma.state.update({ where: { code: "UP" }, data: { isLive: true } });
  const body = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: "UP-DGME" } });
  await prisma.stateCounselling.create({ data: { stateId: up.id, status: "PUBLISHED", publishedAt: new Date(), counsellingBodyId: body.id } });
  const mh = await prisma.state.findUniqueOrThrow({ where: { code: "MH" } });
  await prisma.college.create({ data: { kind: "INDIA", slug: "mh-gmc", name: "MH GMC", city: "Pune", stateId: mh.id, ...ready } });

  await prisma.contentPage.create({ data: { slug: "nmc-rules", kind: "GUIDE", title: "NMC rules", status: "PUBLISHED", publishedAt: new Date(), sort: 2 } });
  await prisma.contentPage.create({ data: { slug: "aiq-or-state-quota", kind: "GUIDE", title: "AIQ or state quota", status: "PUBLISHED", publishedAt: new Date(), sort: 1 } });
  await prisma.contentPage.create({ data: { slug: "draft-guide", kind: "GUIDE", title: "Draft" } });
  await prisma.contentPage.create({ data: { slug: "privacy-policy", kind: "LEGAL", title: "Privacy policy", status: "PUBLISHED", publishedAt: new Date() } });

  const src = await prisma.newsSource.create({ data: { slug: "up-src", name: "UP source", kind: "HTML_LIST", listUrl: "https://upneet.gov.in" } as never });
  await prisma.newsItem.create({ data: { sourceId: src.id, title: "Round 1 result", originalUrl: "https://upneet.gov.in/r1", urlHash: "h1", status: "PUBLISHED", slug: "up-round-1-result", publishedAt: new Date() } as never });
  await prisma.newsItem.create({ data: { sourceId: src.id, title: "Pending", originalUrl: "https://upneet.gov.in/p", urlHash: "h2" } as never });
}

describe("GET /navigation/explore", () => {
  test("live countries with something to open, top 8 colleges, alerts; coming soon; states; guides; pages", async () => {
    await fixture();
    const r = await call("/navigation/explore");
    expect(r.status).toBe(200);
    const b = body(r);
    expect(b.countries.map((c: any) => c.slug)).toEqual(["russia", "kazakhstan"]); // georgia has no page and no live college
    expect(b.countries[0]).toMatchObject({ hasPage: false, liveCollegeCount: 10, nmcAlert: true });
    expect(b.countries[0].colleges).toHaveLength(8);
    expect(b.countries[0].colleges[0]).toEqual({ slug: "ru-college-00", name: "RU College 00", shortName: null });
    expect(b.countries[1]).toMatchObject({ slug: "kazakhstan", hasPage: true, liveCollegeCount: 0, nmcAlert: false, colleges: [] });
    expect(b.comingSoon.map((c: any) => c.slug)).toContain("nepal");
    expect(b.comingSoon.map((c: any) => c.slug)).not.toContain("russia");
    expect(b.states).toEqual(expect.arrayContaining([
      { slug: "uttar-pradesh", name: "Uttar Pradesh", code: "UP", hasPage: true, liveCollegeCount: 0 },
      { slug: "maharashtra", name: "Maharashtra", code: "MH", hasPage: false, liveCollegeCount: 1 },
    ]));
    expect(b.states).toHaveLength(2);
    expect(b.guides).toEqual([{ slug: "aiq-or-state-quota", title: "AIQ or state quota" }, { slug: "nmc-rules", title: "NMC rules" }]);
    expect(b.pages).toEqual([{ slug: "privacy-policy", kind: "LEGAL", title: "Privacy policy" }]);
    expect(r.headers.get("etag")).toBeTruthy();
  });

  test("empty site: empty lists, never an error", async () => {
    const b = body(await call("/navigation/explore"));
    expect(b).toMatchObject({ countries: [], states: [], guides: [], pages: [] });
  });
});

describe("GET /sitemap", () => {
  test("only public things, grouped, with dates", async () => {
    await fixture();
    const b = body(await call("/sitemap"));
    expect(b.colleges.map((c: any) => c.slug)).toHaveLength(11); // 10 abroad + 1 India; the draft is left out
    expect(b.colleges.map((c: any) => c.slug)).not.toContain("ru-draft");
    expect(b.countries.map((c: any) => c.slug)).toEqual(["kazakhstan"]);
    expect(b.states.map((s: any) => s.slug)).toEqual(["uttar-pradesh"]);
    expect(b.guides.map((g: any) => g.slug)).toEqual(["aiq-or-state-quota", "nmc-rules"]);
    expect(b.pages).toEqual([{ slug: "privacy-policy", kind: "LEGAL", updatedAt: expect.any(String) }]);
    expect(b.news.map((n: any) => n.slug)).toEqual(["up-round-1-result"]);
    expect(b.colleges[0].updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
