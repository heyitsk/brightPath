// Compare, step 5a (plan §5.3; history.md D-287..D-291). `GET /compare?slugs=a,b,c`: a matrix of 2-3 colleges with a
// `differs` flag per row, so the website needs no comparing logic. Stateless: the share link is just the slugs.
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { lineTotalInr, nmc2021Status } from "../college/college-readiness";
import { alertOf, cardInclude, noticesFor, oldestCheck, pageWhere, type CardRow } from "../college/college.public.service";
import { COMPARED_ROUNDS, NATIONAL_QUOTAS, usableCategories } from "../finder/finder.service";
import type { Category as NeetCategory } from "../neet/rank-engine";
import { getPublicSiteConfig } from "../site/site.service";
import { buildRows, monthsText, type Cell, type CollegeFacts } from "./compare-rows";

export const MIN_COLLEGES = 2;
export const MAX_COLLEGES = 3;
const SLUG_PATTERN = /^[a-zA-Z0-9-]{1,120}$/;

const num = (d: { toString(): string }) => Number(d.toString());
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export const CLOSING_RANK_NOTE =
  "Closing rank = the last All-India Rank that got a seat in the latest counselling year, the highest across rounds 1 to 3 (lower is harder). " +
  "The first row counts All-India, deemed and central-institute seats, open to every student. The second counts state-quota seats, open to home-state students (and to everyone at some private colleges). " +
  "Management, NRI and other quotas are on each college's page. Past ranks do not guarantee a seat.";

/** Splits `slugs`, lower-cases, trims and removes repeats (keeping the first occurrence's order). 2 to 3 must remain. */
export function parseSlugs(raw: string): string[] {
  const list = [...new Set(raw.split(",").map((s) => s.trim().toLowerCase()).filter((s) => s.length > 0))];
  const bad = list.find((s) => !SLUG_PATTERN.test(s));
  if (bad !== undefined) throw AppError.invalid("Please fix 1 thing below.", [{ path: "slugs", message: `"${bad.slice(0, 40)}" is not a college address. Use letters, numbers and dashes.` }]);
  if (list.length < MIN_COLLEGES) throw AppError.invalid("Please fix 1 thing below.", [{ path: "slugs", message: `Pick at least ${MIN_COLLEGES} different colleges to compare.` }]);
  if (list.length > MAX_COLLEGES) throw AppError.invalid("Please fix 1 thing below.", [{ path: "slugs", message: `You can compare up to ${MAX_COLLEGES} colleges at a time.` }]);
  return list;
}

const loadInclude = {
  ...cardInclude,
  country: { select: { id: true, slug: true, name: true, typicalFlightFromDelhi: true } },
  sourceLinks: { orderBy: [{ checkedAt: "desc" }, { id: "asc" }], include: { source: { select: { title: true, publisher: true, url: true } } } },
} satisfies Prisma.CollegeInclude;
type LoadedCollege = Prisma.CollegeGetPayload<{ include: typeof loadInclude }>;

/** The two closing-rank cells of each Indian college: highest rounds 1-3 closing rank in `year`, national quotas and state quota. */
async function closingRankCells(collegeIds: string[], year: number, category: NeetCategory) {
  const rows = await prisma.closingRank.findMany({
    where: {
      collegeId: { in: collegeIds },
      year,
      round: { in: [...COMPARED_ROUNDS] },
      quota: { in: [...NATIONAL_QUOTAS, "STATE"] },
      category: { in: usableCategories(category) },
      isPwd: false,
    },
    select: { collegeId: true, quota: true, closingRank: true },
  });
  const national = new Map<string, number>();
  const state = new Map<string, number>();
  for (const r of rows) {
    const target = r.quota === "STATE" ? state : national;
    const cur = target.get(r.collegeId);
    if (cur === undefined || r.closingRank > cur) target.set(r.collegeId, r.closingRank);
  }
  return { national, state };
}

function factsOf(
  c: LoadedCollege,
  alert: string,
  rates: ReadonlyMap<string, number>,
  ranks: { national: Map<string, number>; state: Map<string, number> },
): CollegeFacts {
  const i = c.indiaProfile;
  const a = c.abroadProfile;
  const year1 = c.feeLines.find((f) => f.yearNumber === 1);
  // Rupees at today's rates for one part of the year 1 fee (null when there is no year 1 row, or no rate for its currency).
  const year1Part = (part: "tuition" | "hostel") =>
    year1 ? lineTotalInr({ yearNumber: 1, tuition: part === "tuition" ? num(year1.tuition) : 0, hostel: part === "hostel" ? num(year1.hostel) : 0, other: 0, currency: year1.currency }, rates) : null;
  const facts: Record<string, Cell> = {
    ownership: c.ownership,
    establishedYear: c.establishedYear,
    totalCourseFeeInr: c.totalCourseFeeInr,
    year1TuitionInr: year1Part("tuition"),
    year1HostelInr: year1Part("hostel"),
    courseLengthMonths: c.courseLengthMonths,
    nmcAlert: alert,
  };
  if (c.kind === "INDIA") {
    Object.assign(facts, {
      mbbsSeats: i?.mbbsSeats ?? null,
      hospitalBeds: i?.hospitalBeds ?? null,
      serviceBondYears: i?.serviceBondYears ?? null, // 0 = confirmed no bond; null = not recorded
      stipendInr: i?.stipendInr ?? null,
      nmcRecognised: i?.nmcRecognised ?? null,
      closingRankNational: ranks.national.get(c.id) ?? null,
      closingRankState: ranks.state.get(c.id) ?? null,
    });
  } else {
    Object.assign(facts, {
      teachingLanguage: a?.teachingLanguage ?? null,
      wdomsStatus: a?.wdomsListed ?? "UNKNOWN",
      nmc2021Status: a ? nmc2021Status(a) : "UNKNOWN",
      intakeMonths: a ? monthsText(a.intakeMonths) : null,
      seatsForIndians: a?.seatsForIndians ?? null,
      flightFromDelhi: c.country?.typicalFlightFromDelhi ?? null,
    });
  }
  return { kind: c.kind, facts };
}

export async function compareColleges(slugsRaw: string, category: NeetCategory = "GENERAL") {
  const slugs = parseSlugs(slugsRaw);
  const loaded = await prisma.college.findMany({ where: { AND: [pageWhere, { slug: { in: slugs } }] }, include: loadInclude });
  // Request order; a slug with no public page is reported, not guessed at.
  const colleges = slugs.map((s) => loaded.find((c) => c.slug === s)).filter((c): c is LoadedCollege => c !== undefined);
  if (colleges.length < MIN_COLLEGES) throw AppError.notFound("We could not find enough of those colleges to compare.");
  const notFound = slugs.filter((s) => !colleges.some((c) => c.slug === s));

  const currencies = [...new Set(colleges.flatMap((c) => c.feeLines.filter((f) => f.yearNumber === 1 && f.currency !== "INR").map((f) => f.currency)))];
  const indiaIds = colleges.filter((c) => c.kind === "INDIA").map((c) => c.id);
  const yearRow = indiaIds.length ? await prisma.closingRank.aggregate({ where: { collegeId: { in: indiaIds } }, _max: { year: true } }) : null;
  const year = yearRow?._max.year ?? null;

  const [notices, rateRows, ranks, config] = await Promise.all([
    noticesFor(colleges.map((c) => ({ id: c.id, countryId: c.countryId }))),
    currencies.length ? prisma.fxRate.findMany({ where: { currency: { in: currencies } } }) : [],
    year === null ? { national: new Map<string, number>(), state: new Map<string, number>() } : closingRankCells(indiaIds, year, category),
    getPublicSiteConfig(),
  ]);
  const rates = new Map(rateRows.map((r) => [r.currency, num(r.rateToInr)]));
  const alerts = new Map(colleges.map((c) => [c.id, alertOf(notices.get(c.id) ?? [])]));
  const d = config.disclaimers["NOT_GUARANTEED"]!;

  return {
    colleges: colleges.map((c) => ({
      slug: c.slug, kind: c.kind, name: c.name, shortName: c.shortName, city: c.city, state: c.state, country: c.country ? { slug: c.country.slug, name: c.country.name } : null,
      ownership: c.ownership, heroImageUrl: c.heroImageUrl,
      detailLevel: c.status === "READY" ? ("FULL" as const) : ("BASIC" as const),
      indexable: c.status === "READY",
      nmcAlert: alerts.get(c.id)!,
      dataCheckedAt: iso(oldestCheck(c as unknown as CardRow)),
      sources: c.sourceLinks.map((s) => ({ purpose: s.purpose, title: s.source.title, publisher: s.source.publisher, url: s.source.url, checkedAt: s.checkedAt.toISOString() })),
    })),
    notFound,
    rows: buildRows(colleges.map((c) => factsOf(c, alerts.get(c.id)!, rates, ranks))),
    closingRanks: { year, category, note: CLOSING_RANK_NOTE },
    meta: { disclaimer: { key: "NOT_GUARANTEED", version: d.version, text: d.text } },
  };
}
