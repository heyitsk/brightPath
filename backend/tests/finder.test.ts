import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { invalidate } from "../src/lib/cache";
import { prisma } from "../src/lib/prisma";
import { seedReferenceData } from "../prisma/seed/reference";
import { seedCounsellingBodies } from "../prisma/seed/counselling";
import { signUnlockToken } from "../src/modules/enquiry/unlock-token";
import { call } from "./helpers";
import { cleanup, createStaff, loginAs } from "./admin-helpers";
import { EXACT_CSV, EXACT_CUTOFFS } from "./neet-fixtures";

const emails: string[] = [];
const body = (r: { body: unknown }) => r.body as any;
const fieldPaths = (r: { body: unknown }): string[] => ((r.body as any).error?.fields ?? []).map((f: any) => f.path);
const YEAR = 2024;

async function wipe() {
  await prisma.closingRank.deleteMany();
  await prisma.counsellingBody.deleteMany();
  await prisma.college.deleteMany();
  await prisma.neetExamYear.deleteMany();
  await prisma.country.deleteMany();
  await prisma.state.deleteMany();
  await prisma.source.deleteMany();
  await prisma.siteSetting.deleteMany({ where: { key: { startsWith: "finder." } } });
  // Rows were removed behind the caches' backs.
  await invalidate("neet");
  await invalidate("finder");
  await invalidate("site");
}

const ids: Record<string, string> = {};
const slugs = {
  upGovt: "sample-up-government-medical-college",
  upPrivate: "sample-up-private-medical-college",
  kaDeemed: "sample-karnataka-deemed-medical-college",
  noRanks: "sample-draft-without-closing-ranks",
  noOwnership: "sample-draft-without-ownership",
};

async function college(slug: string, stateCode: string, ownership: "GOVERNMENT" | "PRIVATE" | "DEEMED" | null, over: { status?: "DRAFT" | "READY"; fee?: number | null; city?: string } = {}) {
  const st = await prisma.state.findUniqueOrThrow({ where: { code: stateCode } });
  const c = await prisma.college.create({
    data: {
      kind: "INDIA", slug, name: slug.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()), city: over.city ?? "Sample City", stateId: st.id, ownership,
      status: over.status ?? "DRAFT", readyAt: over.status === "READY" ? new Date() : null, totalCourseFeeInr: over.fee ?? null, indiaProfile: { create: {} },
    },
  });
  ids[slug] = c.id;
  return c;
}

async function rank(slug: string, bodyCode: string, quota: string, categoryLabel: string, category: string | null, round: string, closingRank: number, quotaLabel: string | null = null, year = YEAR) {
  const b = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: bodyCode } });
  const s = await prisma.source.upsert({ where: { id: "00000000-0000-7000-8000-000000000001" }, update: {}, create: { id: "00000000-0000-7000-8000-000000000001", kind: "OTHER", title: "Finder test allotment list", url: "https://example.org/allotment.pdf" } });
  await prisma.closingRank.create({
    data: { collegeId: ids[slug]!, counsellingBodyId: b.id, year, quota: quota as never, quotaLabel, category: category as never, categoryLabel, round: round as never, closingRank, sourceId: s.id, checkedAt: new Date() },
  });
}

beforeEach(async () => {
  await wipe();
  await seedReferenceData();
  await seedCounsellingBodies();
  // UP government (BASIC): state quota, OBC. Rounds 1-3 max = 20,000; the stray round's 50,000 must be ignored.
  await college(slugs.upGovt, "UP", "GOVERNMENT");
  await rank(slugs.upGovt, "UP-DGME", "STATE", "OBC", "OBC", "ROUND_1", 15_000);
  await rank(slugs.upGovt, "UP-DGME", "STATE", "OBC", "OBC", "ROUND_3", 20_000);
  await rank(slugs.upGovt, "UP-DGME", "STATE", "OBC", "OBC", "STRAY", 50_000);
  // UP private (BASIC): state quota open to all; a minority row that must never be matched.
  await college(slugs.upPrivate, "UP", "PRIVATE");
  await rank(slugs.upPrivate, "UP-DGME", "STATE", "Open to all", "OPEN", "ROUND_2", 300_000);
  await rank(slugs.upPrivate, "UP-DGME", "OTHER", "Open to all", "OPEN", "ROUND_1", 900_000, "Muslim minority");
  // Karnataka deemed (READY, with a fee): MCC deemed quota.
  await college(slugs.kaDeemed, "KA", "DEEMED", { status: "READY", fee: 10_000_000, city: "Manipal" });
  await rank(slugs.kaDeemed, "MCC", "DEEMED", "Open to all", "OPEN", "ROUND_1", 60_000);
  // Not shown anywhere public: a draft with no closing ranks, a draft without ownership.
  await college(slugs.noRanks, "MH", "GOVERNMENT");
  await college(slugs.noOwnership, "UP", null);
  await rank(slugs.noOwnership, "UP-DGME", "STATE", "OBC", "OBC", "ROUND_1", 40_000);
});
afterAll(async () => {
  await wipe();
  await cleanup(emails);
});

const token = () => signUnlockToken("00000000-0000-7000-8000-00000000aaaa", new Date()).token;
const search = (json: Record<string, unknown>, unlock = true) =>
  call("/finder/search", { method: "POST", json, headers: unlock ? { "x-unlock-token": token() } : {} });
const found = (r: { body: unknown }) => body(r).india.items.map((i: any) => i.college.slug);

describe("finder: matching", () => {
  test("UP OBC student: home-state government seat, deemed seat and UP private seat; most competitive first; stray round ignored", async () => {
    const r = await search({ rank: 18_000, category: "OBC", homeStateSlug: "uttar-pradesh" });
    expect(r.status).toBe(200);
    expect(found(r)).toEqual([slugs.upGovt, slugs.kaDeemed, slugs.upPrivate]);
    const b = body(r);
    expect(b.outcome).toBe("OK");
    expect(b.student).toMatchObject({ rankRange: { from: 18_000, to: 18_000 }, basisYear: null, rankGiven: true, homeState: { slug: "uttar-pradesh" } });
    const govt = b.india.items[0];
    expect(govt.fit).toBe("LIKELY");
    expect(govt.compared).toMatchObject({ year: YEAR, quota: "STATE", categoryLabel: "OBC", round: "ROUND_3", closingRank: 20_000, counsellingBody: { code: "UP-DGME" } });
    expect(govt.college).toMatchObject({ detailLevel: "BASIC", totalCourseFeeInr: null });
    expect(govt.reasons.map((x: any) => x.code)).toEqual(["CLOSING_RANK_ABOVE_YOUR_RANGE", "HOME_STATE_QUOTA", "FEES_NOT_CHECKED_YET", "DETAILS_BEING_CHECKED"]);
    expect(b.india.items[1].college.detailLevel).toBe("FULL");
    expect(b.india.items[2].compared.quota).toBe("STATE"); // the minority row (900,000) was not used
    expect(b.india).toMatchObject({ totalMatched: 3, locked: 0, nextCursor: null, closingRankYear: YEAR });
    expect(b.meta.disclaimer.key).toBe("NOT_GUARANTEED");
  });

  test("a student from another state: no UP government seat; UP private still matched (setting), until the setting is emptied", async () => {
    const r = await search({ rank: 18_000, category: "OBC", homeStateSlug: "bihar" });
    expect(found(r)).toEqual([slugs.kaDeemed, slugs.upPrivate]);
    expect(body(r).india.items[1].reasons.map((x: any) => x.code)).toContain("STATE_QUOTA_OPEN_TO_ALL_STATES");

    await prisma.siteSetting.create({ data: { key: "finder.privateStateQuotaOpenStates", value: [] } });
    expect(found(await search({ rank: 18_000, category: "OBC", homeStateSlug: "bihar" }))).toEqual([slugs.kaDeemed]);
  });

  test("category: a General student cannot use OBC seats; open-to-all seats count for everyone", async () => {
    const r = await search({ rank: 18_000, category: "GENERAL", homeStateSlug: "uttar-pradesh" });
    expect(found(r)).toEqual([slugs.kaDeemed, slugs.upPrivate]);
    expect(body(r).india.items[0].reasons.map((x: any) => x.code)).toContain("OPEN_TO_ALL_CATEGORIES");
  });

  test("CLOSE and STRETCH bands; stretches only when nothing else fits", async () => {
    const only = { ownership: ["GOVERNMENT"], stateSlugs: ["uttar-pradesh"], category: "OBC", homeStateSlug: "uttar-pradesh" };
    expect(body(await search({ ...only, rank: 21_000 })).india.items[0]).toMatchObject({ fit: "STRETCH", college: { slug: slugs.upGovt } });
    expect(body(await search({ ...only, rank: 24_000 })).india.items).toEqual([]);
    // With the deemed college also matching (LIKELY), the stretch is hidden.
    expect(found(await search({ rank: 21_000, category: "OBC", homeStateSlug: "uttar-pradesh" }))).not.toContain(slugs.upGovt);
  });

  test("budget: a known fee above it is left out; unknown fees stay with a note", async () => {
    const r = await search({ rank: 18_000, category: "OBC", homeStateSlug: "uttar-pradesh", budgetInr: 5_000_000 });
    expect(found(r)).toEqual([slugs.upGovt, slugs.upPrivate]);
    const ok = await search({ rank: 18_000, category: "OBC", homeStateSlug: "uttar-pradesh", budgetInr: 12_000_000 });
    expect(body(ok).india.items.find((i: any) => i.college.slug === slugs.kaDeemed).reasons.map((x: any) => x.code)).toContain("FITS_BUDGET");
  });

  test("private includes trust-run colleges, from the field and from the search box (D-299)", async () => {
    await prisma.college.update({ where: { id: ids[slugs.upPrivate]! }, data: { ownership: "TRUST" } });
    const base = { rank: 18_000, category: "OBC", homeStateSlug: "uttar-pradesh" };
    const r = await search({ ...base, ownership: ["PRIVATE"] });
    expect(found(r)).toEqual([slugs.upPrivate]);
    expect(body(r).india.items[0].college.ownership).toBe("TRUST");
    expect(found(await search({ ...base, text: "private" }))).toEqual([slugs.upPrivate]);
    expect(found(await search({ ...base, ownership: ["GOVERNMENT", "DEEMED"] }))).toEqual([slugs.upGovt, slugs.kaDeemed]);
  });

  test("the search box: filters from text, explicit fields win", async () => {
    const r = await search({ rank: 18_000, category: "OBC", homeStateSlug: "bihar", text: "private colleges in UP under 1 crore" });
    expect(found(r)).toEqual([slugs.upPrivate]);
    expect(body(r).interpretedAs.map((c: any) => c.type)).toEqual(["BUDGET", "OWNERSHIP", "STATE"]);
    const explicit = await search({ rank: 18_000, category: "OBC", homeStateSlug: "bihar", text: "private", ownership: ["DEEMED"] });
    expect(found(explicit)).toEqual([slugs.kaDeemed]);
    expect(found(await search({ rank: 18_000, category: "OBC", homeStateSlug: "bihar", text: "manipal" }))).toEqual([slugs.kaDeemed]);
    const abroad = await search({ rank: 18_000, category: "OBC", homeStateSlug: "bihar", text: "abroad" });
    expect(body(abroad).notes[0]).toContain("not in the College Finder yet");
  });

  test("colleges that are not ready and not BASIC are never matched", async () => {
    const all = found(await search({ rank: 1, category: "OBC", homeStateSlug: "uttar-pradesh" }));
    expect(all).not.toContain(slugs.noOwnership);
    expect(all).not.toContain(slugs.noRanks);
  });
});

describe("finder: each list in its own latest year (D-298)", () => {
  const upObc = { rank: 18_000, category: "OBC", homeStateSlug: "uttar-pradesh" };
  const compared = (r: { body: unknown }) => Object.fromEntries(body(r).india.items.map((i: any) => [i.college.slug, [i.compared.year, i.compared.closingRank]]));

  test("a new year for one body replaces its own old list and leaves the other bodies' lists in place", async () => {
    await rank(slugs.kaDeemed, "MCC", "DEEMED", "Open to all", "OPEN", "ROUND_1", 55_000, null, YEAR + 1);
    const r = await search(upObc);
    expect(compared(r)).toEqual({ [slugs.upGovt]: [YEAR, 20_000], [slugs.kaDeemed]: [YEAR + 1, 55_000], [slugs.upPrivate]: [YEAR, 300_000] });
    expect(body(r).india.closingRankYear).toBe(YEAR + 1);
    expect(body(r).india.items[1].reasons[0].text).toContain(`MCC ${YEAR + 1}, round 1`);
  });

  test("a category the new file does not have keeps its older list", async () => {
    await rank(slugs.upPrivate, "UP-DGME", "STATE", "Open to all", "OPEN", "ROUND_1", 250_000, null, YEAR + 1);
    expect(compared(await search(upObc))).toMatchObject({ [slugs.upGovt]: [YEAR, 20_000], [slugs.upPrivate]: [YEAR + 1, 250_000] });
  });

  test("a new year with only a stray round does not hide the last regular rounds", async () => {
    await rank(slugs.upGovt, "UP-DGME", "STATE", "OBC", "OBC", "STRAY", 70_000, null, YEAR + 1);
    expect(compared(await search(upObc))).toMatchObject({ [slugs.upGovt]: [YEAR, 20_000] });
  });
});

describe("finder: gating", () => {
  test("without a valid token only the free results are sent; locked ones are absent from the payload", async () => {
    for (const unlock of [false, "forged.token"] as const) {
      const r = await call("/finder/search", { method: "POST", json: { rank: 18_000, category: "OBC", homeStateSlug: "uttar-pradesh" }, headers: unlock ? { "x-unlock-token": unlock } : {} });
      expect(found(r)).toEqual([slugs.upGovt, slugs.kaDeemed]);
      expect(body(r).india).toMatchObject({ totalMatched: 3, locked: 1, nextCursor: null });
      expect(JSON.stringify(r.body)).not.toContain(slugs.upPrivate);
    }
  });

  test("the free count is a setting", async () => {
    await prisma.siteSetting.create({ data: { key: "finder.freeResultsPerGroup", value: 0 } });
    const r = await search({ rank: 18_000, category: "OBC", homeStateSlug: "uttar-pradesh" }, false);
    expect(body(r).india).toMatchObject({ items: [], totalMatched: 3, locked: 3 });
  });
});

describe("finder: score, validation", () => {
  test("a score is turned into a rank range with the published NEET year; below the cut-off gives no results", async () => {
    expect((await search({ score: 600, category: "OBC", homeStateSlug: "uttar-pradesh" })).status).toBe(404); // nothing published yet
    const u = await createStaff("ADMIN");
    emails.push(u.email);
    const h = await loginAs(u.email);
    const source = await prisma.source.create({ data: { kind: "NTA", title: "Finder test NTA notice", url: "https://exams.nta.ac.in/NEET/" } });
    expect((await call("/admin/neet/years", { method: "POST", headers: h, json: { year: YEAR, appeared: 100, sourceId: source.id, checkedAt: new Date(Date.now() - 86_400_000).toISOString() } })).status).toBe(201);
    expect((await call(`/admin/neet/years/${YEAR}/distribution`, { method: "PUT", headers: h, json: { csv: EXACT_CSV } })).status).toBe(200);
    expect((await call(`/admin/neet/years/${YEAR}/cutoffs`, { method: "PUT", headers: h, json: { cutoffs: EXACT_CUTOFFS } })).status).toBe(200);
    expect((await call(`/admin/neet/years/${YEAR}/publish`, { method: "POST", headers: h })).status).toBe(200);

    const expected = body(await call("/neet/rank?score=600&category=OBC")).result.allIndiaRank;
    const r = await search({ score: 600, category: "OBC", homeStateSlug: "uttar-pradesh" });
    expect(body(r).student).toMatchObject({ rankRange: expected, basisYear: YEAR, rankGiven: false });
    expect(found(r)).toEqual([slugs.upGovt, slugs.kaDeemed, slugs.upPrivate]);

    // The closing ranks' own year is published without score counts (as NEET 2025 is): use the newest year that has them, and say so.
    expect(body(r).india.items.flatMap((i: any) => i.reasons.map((x: any) => x.code))).not.toContain("NEET_YEAR_DIFFERS");
    await prisma.closingRank.updateMany({ data: { year: YEAR + 1 } });
    expect((await call("/admin/neet/years", { method: "POST", headers: h, json: { year: YEAR + 1, appeared: 100, rankData: false, sourceId: source.id, checkedAt: new Date(Date.now() - 86_400_000).toISOString() } })).status).toBe(201);
    expect((await call(`/admin/neet/years/${YEAR + 1}/cutoffs`, { method: "PUT", headers: h, json: { cutoffs: EXACT_CUTOFFS } })).status).toBe(200);
    expect((await call(`/admin/neet/years/${YEAR + 1}/publish`, { method: "POST", headers: h })).status).toBe(200);
    const other = await search({ score: 600, category: "OBC", homeStateSlug: "uttar-pradesh" });
    expect(body(other)).toMatchObject({ outcome: "OK", student: { rankRange: expected, basisYear: YEAR }, india: { closingRankYear: YEAR + 1 } });
    expect(found(other)).toEqual([slugs.upGovt, slugs.kaDeemed, slugs.upPrivate]);
    for (const i of body(other).india.items) expect(i.reasons.map((x: any) => x.code)).toContain("NEET_YEAR_DIFFERS");

    const low = await search({ score: 100, category: "GENERAL", homeStateSlug: "uttar-pradesh" });
    expect(body(low)).toMatchObject({ outcome: "BELOW_CUTOFF", student: { rankRange: null }, india: { items: [], totalMatched: 0 } });
  });

  test("422: neither or both of score and rank; unknown home state; bad cursor", async () => {
    expect(fieldPaths(await search({ category: "OBC", homeStateSlug: "uttar-pradesh" }))).toEqual(["score"]);
    expect(fieldPaths(await search({ score: 500, rank: 10, category: "OBC", homeStateSlug: "uttar-pradesh" }))).toEqual(["score"]);
    expect(fieldPaths(await search({ rank: 10, category: "OBC", homeStateSlug: "atlantis" }))).toEqual(["homeStateSlug"]);
    expect(fieldPaths(await search({ rank: 10, category: "OBC", homeStateSlug: "uttar-pradesh", cursor: "bm90LWEtbnVtYmVy" }))).toEqual(["cursor"]);
    expect((await search({ rank: 10, category: "OPEN", homeStateSlug: "uttar-pradesh" })).status).toBe(422);
  });
});

describe("GET /finder/parse", () => {
  test("chips for the search box", async () => {
    const r = await call(`/finder/parse?q=${encodeURIComponent("deemed in Karnataka under 1.2 cr")}`);
    expect(r.status).toBe(200);
    expect(body(r).filters).toEqual({ ownership: ["DEEMED"], stateSlugs: ["karnataka"], budgetInr: 12_000_000, scope: "INDIA" });
    expect(body(r).notes).toEqual([]);
  });
});

describe("BASIC colleges: own page only (D-274..D-276)", () => {
  test("college page and closing ranks answer, marked BASIC and not indexable", async () => {
    const page = await call(`/colleges/${slugs.upGovt}`);
    expect(page.status).toBe(200);
    expect(body(page).college).toMatchObject({ detailLevel: "BASIC", indexable: false, fee: null, totalCourseFeeInr: null, closingRanksSummary: { latestYear: YEAR, rowCount: 3 } });
    expect((await call(`/colleges/${slugs.upGovt}/closing-ranks`)).status).toBe(200);
    expect(body(await call(`/colleges/${slugs.kaDeemed}`)).college).toMatchObject({ detailLevel: "FULL", indexable: true });
  });

  test("drafts without closing ranks or without ownership still answer 404", async () => {
    expect((await call(`/colleges/${slugs.noRanks}`)).status).toBe(404);
    expect((await call(`/colleges/${slugs.noOwnership}`)).status).toBe(404);
    expect((await call(`/colleges/${slugs.noOwnership}/closing-ranks`)).status).toBe(404);
  });

  test("not in the directory, the sitemap, menus or another college's nearby list", async () => {
    const list = body(await call("/colleges?kind=INDIA")).items.map((c: any) => c.slug);
    expect(list).toEqual([slugs.kaDeemed]);
    const sitemap = JSON.stringify(body(await call("/sitemap")));
    expect(sitemap).not.toContain(slugs.upGovt);
    expect(JSON.stringify(body(await call("/navigation/explore")))).not.toContain(slugs.upGovt);
    expect(body(await call(`/colleges/${slugs.upPrivate}`)).college.nearby.map((c: any) => c.slug)).not.toContain(slugs.upGovt);
  });
});
