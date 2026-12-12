import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { invalidate } from "../src/lib/cache";
import { prisma } from "../src/lib/prisma";
import { seedReferenceData } from "../prisma/seed/reference";
import { seedCounsellingBodies } from "../prisma/seed/counselling";
import { call } from "./helpers";

const body = (r: { body: unknown }) => r.body as any;
const YEAR = 2024;
const SRC_ID = "00000000-0000-7000-8000-000000000002";

async function wipe() {
  await prisma.nmcNotice.deleteMany();
  await prisma.closingRank.deleteMany();
  await prisma.counsellingBody.deleteMany();
  await prisma.college.deleteMany();
  await prisma.fxRate.deleteMany();
  await prisma.country.deleteMany();
  await prisma.state.deleteMany();
  await prisma.source.deleteMany();
  await invalidate("site");
}

const ids: Record<string, string> = {};
const S = {
  upGovt: "sample-up-government-medical-college",
  upPrivate: "sample-up-private-medical-college",
  kaDeemed: "sample-karnataka-deemed-medical-college",
  oldYear: "sample-college-with-only-2023-ranks",
  noRanks: "sample-draft-without-closing-ranks",
  russia: "sample-russian-medical-university",
  hidden: "sample-russian-college-country-not-live",
};

const D = (s: string) => new Date(s);

async function source() {
  return prisma.source.upsert({ where: { id: SRC_ID }, update: {}, create: { id: SRC_ID, kind: "OTHER", title: "Compare test source", publisher: "Test publisher", url: "https://example.org/list.pdf" } });
}

async function india(slug: string, stateCode: string, ownership: "GOVERNMENT" | "PRIVATE" | "DEEMED", over: { status?: "DRAFT" | "READY"; fee?: number; seats?: number; beds?: number; bond?: number } = {}) {
  const st = await prisma.state.findUniqueOrThrow({ where: { code: stateCode } });
  const ready = over.status === "READY";
  const c = await prisma.college.create({
    data: {
      kind: "INDIA", slug, name: slug.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()), city: "Sample City", stateId: st.id, ownership,
      status: over.status ?? "DRAFT", readyAt: ready ? new Date() : null, totalCourseFeeInr: over.fee ?? null, courseLengthMonths: ready ? 54 : null,
      indiaProfile: { create: { mbbsSeats: over.seats ?? null, hospitalBeds: over.beds ?? null, serviceBondYears: over.bond ?? null, nmcRecognised: ready ? true : null } },
    },
  });
  ids[slug] = c.id;
  return c;
}

async function rank(slug: string, bodyCode: string, quota: string, categoryLabel: string, category: string | null, round: string, closingRank: number, over: { year?: number; isPwd?: boolean } = {}) {
  const b = await prisma.counsellingBody.findUniqueOrThrow({ where: { code: bodyCode } });
  const s = await source();
  await prisma.closingRank.create({
    data: { collegeId: ids[slug]!, counsellingBodyId: b.id, year: over.year ?? YEAR, quota: quota as never, category: category as never, categoryLabel, isPwd: over.isPwd ?? false, round: round as never, closingRank, sourceId: s.id, checkedAt: new Date() },
  });
}

async function abroad(slug: string, countrySlug: string, over: { status?: "DRAFT" | "READY" } = {}) {
  const s = await source();
  const country = await prisma.country.findUniqueOrThrow({ where: { slug: countrySlug } });
  const c = await prisma.college.create({
    data: {
      kind: "ABROAD", slug, name: slug.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()), city: "Kazan", countryId: country.id, ownership: "GOVERNMENT",
      status: over.status ?? "READY", readyAt: new Date(), courseLengthMonths: 72, totalCourseFeeInr: 3_000_000, establishedYear: 1804,
      abroadProfile: { create: { wdomsListed: "LISTED", teachingLanguage: "English", intakeMonths: [9, 2], seatsForIndians: 50, nmcLengthOk: true, nmcEnglishOk: true, nmcInternshipOk: true } },
      feeLines: { create: [{ yearNumber: 1, tuition: 5000, hostel: 1000, other: 500, currency: "USD", sourceId: s.id, checkedAt: D("2026-10-30") }] },
      sourceLinks: { create: [{ sourceId: s.id, purpose: "FEE_NOTICE", checkedAt: D("2026-10-28") }] },
    },
  });
  ids[slug] = c.id;
  return c;
}

beforeEach(async () => {
  await wipe();
  await seedReferenceData();
  await seedCounsellingBodies();
  await prisma.fxRate.create({ data: { currency: "USD", rateToInr: 88.5, asOf: D("2026-10-01") } });

  // UP government (BASIC): state quota. General R1 5,000; OBC R1 15,000 and R3 20,000; stray 50,000 and a PwD row 90,000 must be ignored.
  await india(S.upGovt, "UP", "GOVERNMENT");
  await rank(S.upGovt, "UP-DGME", "STATE", "General", "GENERAL", "ROUND_1", 5_000);
  await rank(S.upGovt, "UP-DGME", "STATE", "OBC", "OBC", "ROUND_1", 15_000);
  await rank(S.upGovt, "UP-DGME", "STATE", "OBC", "OBC", "ROUND_3", 20_000);
  await rank(S.upGovt, "UP-DGME", "STATE", "OBC", "OBC", "STRAY", 50_000);
  await rank(S.upGovt, "UP-DGME", "STATE", "General", "GENERAL", "ROUND_2", 90_000, { isPwd: true });
  // UP private (BASIC): state seat open to all; a minority row (other quota) is not shown.
  await india(S.upPrivate, "UP", "PRIVATE");
  await rank(S.upPrivate, "UP-DGME", "STATE", "Open to all", "OPEN", "ROUND_2", 300_000);
  await rank(S.upPrivate, "UP-DGME", "OTHER", "Open to all", "OPEN", "ROUND_1", 900_000);
  // Karnataka deemed (READY, with a fee): deemed quota.
  await india(S.kaDeemed, "KA", "DEEMED", { status: "READY", fee: 10_000_000, seats: 150, beds: 800, bond: 0 });
  await rank(S.kaDeemed, "MCC", "DEEMED", "Open to all", "OPEN", "ROUND_1", 60_000);
  await rank(S.kaDeemed, "MCC", "DEEMED", "Open to all", "OPEN", "ROUND_2", 65_000);
  // Only an older year of ranks.
  await india(S.oldYear, "MH", "PRIVATE");
  await rank(S.oldYear, "MCC", "ALL_INDIA", "General", "GENERAL", "ROUND_1", 111_000, { year: 2023 });
  // A draft with no closing ranks: has no page.
  await india(S.noRanks, "MH", "GOVERNMENT");
  // Foreign: Russia live and ready; a ready college in a country that is not live.
  await prisma.country.update({ where: { slug: "russia" }, data: { status: "LIVE", typicalFlightFromDelhi: "About 5 hours" } });
  await abroad(S.russia, "russia");
  await prisma.country.update({ where: { slug: "kazakhstan" }, data: { status: "COMING_SOON" } });
  await abroad(S.hidden, "kazakhstan");
});
afterAll(wipe);

const compare = (slugs: string[], qs = "") => call(`/compare?slugs=${slugs.join(",")}${qs}`);
const row = (r: { body: unknown }, key: string) => body(r).rows.find((x: any) => x.key === key);

describe("compare: who and how many", () => {
  test("2 and 3 colleges answer in the order asked, with the disclaimer", async () => {
    const r2 = await compare([S.kaDeemed, S.upGovt]);
    expect(r2.status).toBe(200);
    expect(body(r2).colleges.map((c: any) => c.slug)).toEqual([S.kaDeemed, S.upGovt]);
    expect(body(r2).meta.disclaimer.key).toBe("NOT_GUARANTEED");
    const r3 = await compare([S.upPrivate, S.kaDeemed, S.upGovt]);
    expect(body(r3).colleges.map((c: any) => c.slug)).toEqual([S.upPrivate, S.kaDeemed, S.upGovt]);
    expect(body(r3).rows.every((x: any) => x.values.length === 3)).toBe(true);
  });

  test("slugs are case-insensitive and repeats are ignored", async () => {
    const r = await call(`/compare?slugs=${S.kaDeemed.toUpperCase()},${S.upGovt},${S.kaDeemed}`);
    expect(r.status).toBe(200);
    expect(body(r).colleges.map((c: any) => c.slug)).toEqual([S.kaDeemed, S.upGovt]);
  });

  test("1 slug, 4 slugs, repeats of one slug, a missing parameter or odd characters: 422 on `slugs`", async () => {
    for (const slugs of [[S.upGovt], [S.upGovt, S.upPrivate, S.kaDeemed, S.russia], [S.upGovt, S.upGovt]]) {
      const r = await compare(slugs);
      expect(r.status).toBe(422);
      expect(body(r).error.fields.map((f: any) => f.path)).toContain("slugs");
    }
    expect((await call("/compare")).status).toBe(422);
    expect((await call("/compare?slugs=a,b%20c")).status).toBe(422);
    expect((await compare([S.upGovt, S.kaDeemed], "&category=OPEN")).status).toBe(422);
  });

  test("a slug with no page is listed in `notFound` while 2 or more are found; a draft looks like a missing one", async () => {
    const r = await compare([S.upGovt, S.noRanks, S.kaDeemed]);
    expect(r.status).toBe(200);
    expect(body(r).colleges.map((c: any) => c.slug)).toEqual([S.upGovt, S.kaDeemed]);
    expect(body(r).notFound).toEqual([S.noRanks]);
    expect(row(r, "mbbsSeats").values).toHaveLength(2);
  });

  test("fewer than 2 found is a plain 404; so is a foreign college whose country is not live", async () => {
    expect((await compare([S.upGovt, S.noRanks])).status).toBe(404);
    expect((await compare(["no-such-college", "another-missing-one"])).status).toBe(404);
    expect((await compare([S.upGovt, S.hidden])).status).toBe(404);
    const withRussia = await compare([S.upGovt, S.russia, S.hidden]);
    expect(withRussia.status).toBe(200);
    expect(body(withRussia).notFound).toEqual([S.hidden]);
  });

  test("columns: BASIC vs FULL, noindex flag, sources and the NMC alert chip", async () => {
    const r = await compare([S.upGovt, S.russia]);
    const [basic, full] = body(r).colleges;
    expect(basic).toMatchObject({ kind: "INDIA", detailLevel: "BASIC", indexable: false, nmcAlert: "NONE", country: null });
    expect(basic.state).toMatchObject({ code: "UP" });
    expect(full).toMatchObject({ kind: "ABROAD", detailLevel: "FULL", indexable: true, country: { slug: "russia" } });
    expect(full.sources[0]).toMatchObject({ purpose: "FEE_NOTICE", title: "Compare test source" });
    expect(JSON.stringify(body(r))).not.toContain("internalNotes");
  });
});

describe("compare: the matrix", () => {
  test("two Indian colleges: India rows only, with `differs`; a BASIC college's empty cells are null", async () => {
    const r = await compare([S.kaDeemed, S.upGovt]);
    const keys = body(r).rows.map((x: any) => x.key);
    expect(keys).toContain("mbbsSeats");
    expect(keys).not.toContain("teachingLanguage");
    expect(row(r, "mbbsSeats")).toMatchObject({ values: [150, null], differs: true, unit: "COUNT", appliesTo: "INDIA", group: "ADMISSION" });
    expect(row(r, "totalCourseFeeInr")).toMatchObject({ values: [10_000_000, null], differs: true, unit: "INR" });
    expect(row(r, "ownership")).toMatchObject({ values: ["DEEMED", "GOVERNMENT"], differs: true });
    expect(row(r, "nmcAlert")).toMatchObject({ values: ["NONE", "NONE"], differs: false });
    expect(row(r, "serviceBondYears").values).toEqual([0, null]); // 0 = confirmed no bond, null = not recorded
  });

  test("India and abroad together: each side's rows, null for the other kind, fees converted at the stored rate", async () => {
    const r = await compare([S.kaDeemed, S.russia]);
    expect(row(r, "teachingLanguage")).toMatchObject({ values: [null, "English"], differs: false });
    expect(row(r, "intakeMonths").values).toEqual([null, "Feb, Sep"]);
    expect(row(r, "flightFromDelhi").values).toEqual([null, "About 5 hours"]);
    expect(row(r, "wdomsStatus").values).toEqual([null, "LISTED"]);
    expect(row(r, "nmc2021Status").values).toEqual([null, "MEETS"]);
    expect(row(r, "seatsForIndians").values).toEqual([null, 50]);
    expect(row(r, "mbbsSeats")).toMatchObject({ values: [150, null], differs: false });
    expect(row(r, "year1TuitionInr").values).toEqual([null, 442_500]); // 5,000 USD x 88.5
    expect(row(r, "year1HostelInr").values).toEqual([null, 88_500]);
    expect(row(r, "totalCourseFeeInr").values).toEqual([10_000_000, 3_000_000]);
    expect(row(r, "courseLengthMonths")).toMatchObject({ values: [54, 72], differs: true, unit: "MONTHS" });
  });

  test("a foreign fee with no exchange rate shows null, never a wrong number", async () => {
    await prisma.fxRate.deleteMany();
    const r = await compare([S.kaDeemed, S.russia]);
    expect(row(r, "year1TuitionInr").values).toEqual([null, null]);
    expect(row(r, "year1TuitionInr").differs).toBe(false);
  });

  test("an active NMC notice raises the chip and the row differs", async () => {
    await prisma.nmcNotice.create({
      data: { scope: "COLLEGE", collegeId: ids[S.kaDeemed]!, title: "Notice", url: "https://example.org/n", publishedAt: D("2026-10-01"), severity: "WARNING", isActive: true, checkedAt: new Date() },
    });
    const r = await compare([S.kaDeemed, S.upGovt]);
    expect(row(r, "nmcAlert")).toMatchObject({ values: ["WARNING", "NONE"], differs: true });
    expect(body(r).colleges[0].nmcAlert).toBe("WARNING");
  });
});

describe("compare: the two closing-rank rows", () => {
  test("General (default): state row = best of General and Open seats in rounds 1-3 only; stray, PwD and other quotas are ignored", async () => {
    const r = await compare([S.upGovt, S.upPrivate, S.kaDeemed]);
    expect(body(r).closingRanks).toMatchObject({ year: YEAR, category: "GENERAL" });
    expect(body(r).closingRanks.note).toContain("Past ranks do not guarantee");
    expect(row(r, "closingRankNational")).toMatchObject({ values: [null, null, 65_000], differs: true, unit: "RANK", appliesTo: "INDIA" }); // deemed: R2 65,000 beats R1 60,000
    expect(row(r, "closingRankState").values).toEqual([5_000, 300_000, null]); // govt: the OBC rows are not a General student's; the private minority row (900,000) is not used
  });

  test("`category=OBC` adds that category's rows (rounds 1-3 highest, not the 50,000 stray) next to General and Open", async () => {
    const r = await compare([S.upGovt, S.kaDeemed], "&category=OBC");
    expect(body(r).closingRanks.category).toBe("OBC");
    expect(row(r, "closingRankState").values).toEqual([20_000, null]);
  });

  test("the year is the newest among the colleges; a college without it shows null instead of an older year's figure", async () => {
    const r = await compare([S.oldYear, S.upGovt]);
    expect(body(r).closingRanks.year).toBe(YEAR);
    expect(row(r, "closingRankNational").values).toEqual([null, null]);
    const onlyOld = await compare([S.oldYear, S.noRanks, S.russia]);
    expect(body(onlyOld).closingRanks.year).toBe(2023);
    expect(row(onlyOld, "closingRankNational").values).toEqual([111_000, null]);
  });

  test("no Indian college in the comparison: no closing-rank rows and a null year", async () => {
    await abroad("sample-second-russian-university", "russia");
    const r = await compare([S.russia, "sample-second-russian-university"]);
    expect(body(r).closingRanks.year).toBeNull();
    expect(body(r).rows.map((x: any) => x.key)).not.toContain("closingRankNational");
  });
});

describe("compare: caching", () => {
  test("ETag, and If-None-Match gives 304", async () => {
    const first = await compare([S.kaDeemed, S.upGovt]);
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();
    const again = await call(`/compare?slugs=${S.kaDeemed},${S.upGovt}`, { headers: { "if-none-match": etag! } });
    expect(again.status).toBe(304);
  });
});
