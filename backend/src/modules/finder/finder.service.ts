// College Finder, India half (step 5c; plan §5.2 and "Step 5c plan"; history.md D-274..D-281).
//
// A student gives a NEET score (or rank), category, PwD and home state; we work out their All-India rank range, take each
// college's past closing ranks they can use, and say LIKELY / CLOSE / STRETCH with fixed-template reasons.
// Abroad results are not built yet (D-280).
import type { CollegeOwnership, Prisma } from "../../generated/prisma/client";
import { cached } from "../../lib/cache";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { basicIndiaWhere } from "../college/college.public.service";
import { verifyUnlockToken } from "../enquiry/unlock-token";
import { getDataSources, getRank } from "../neet/neet.service";
import type { Category as NeetCategory } from "../neet/rank-engine";
import { getPublicSiteConfig, getSetting } from "../site/site.service";
import type { Static } from "elysia";
import type { FinderItemSchema } from "./finder.schemas";
import { parseQuery, type ParseDict, type ParsedOwnership, type ParsedQuery } from "./query-parser";

export type Fit = "LIKELY" | "CLOSE" | "STRETCH";
const FIT_ORDER: Record<Fit, number> = { LIKELY: 0, CLOSE: 1, STRETCH: 2 };

/** Regular rounds only: stray rounds fill leftover seats with fresh allotments and swing widely (D-279). */
export const COMPARED_ROUNDS = ["ROUND_1", "ROUND_2", "ROUND_3"] as const;
/** Quotas anyone in India can take through MCC. */
export const NATIONAL_QUOTAS = ["ALL_INDIA", "DEEMED", "CENTRAL_INSTITUTE"] as const;
/** Ownerships whose state-quota seats a listed state opens to every student (D-277). */
const OPEN_STATE_QUOTA_OWNERSHIP: ReadonlySet<CollegeOwnership> = new Set(["PRIVATE", "TRUST", "DEEMED"]);
/** Ownerships a chosen college type covers: trust-run colleges are private to a student (D-299). */
export const ownershipsOf = (types: readonly ParsedOwnership[]): CollegeOwnership[] => types.flatMap((t): CollegeOwnership[] => (t === "PRIVATE" ? ["PRIVATE", "TRUST"] : [t]));
/** Unlocked results per page. */
export const PAGE_SIZE = 20;

/** Indian colleges the Finder may show: READY ones and BASIC ones (D-274). Foreign colleges are not in this step. */
export const finderIndiaWhere: Prisma.CollegeWhereInput = { kind: "INDIA", OR: [{ status: "READY" }, basicIndiaWhere] };

// ---- pure rules (unit-tested) ------------------------------------------------------------------

export interface RankRange {
  from: number;
  to: number;
}

/**
 * Fit of a closing rank against the student's likely rank range [from = best, to = worst] (lower rank = better):
 * LIKELY when even the worst likely rank got in last year; CLOSE when the closing rank falls inside the range;
 * STRETCH when the best likely rank misses by at most `stretchPct` percent. Otherwise null (not shown).
 */
export function fitOf(closingRank: number, range: RankRange, stretchPct: number): Fit | null {
  if (range.to <= closingRank) return "LIKELY";
  if (range.from <= closingRank) return "CLOSE";
  if (range.from <= closingRank * (1 + stretchPct / 100)) return "STRETCH";
  return null;
}

/** The closing-rank categories a student of this category can use: their own, General (open merit) and Open to all. */
export function usableCategories(category: NeetCategory): Array<NeetCategory | "OPEN"> {
  return [...new Set<NeetCategory | "OPEN">([category, "GENERAL", "OPEN"])];
}

export interface EligibilityRow {
  quota: string;
  collegeStateId: string | null;
  collegeStateCode: string | null;
  collegeOwnership: CollegeOwnership | null;
}

/** How the student can use a row's seats, or null when they cannot (D-277, D-278). */
export function seatRoute(row: EligibilityRow, homeStateId: string, openStates: ReadonlySet<string>): "NATIONAL" | "HOME_STATE" | "OPEN_STATE" | null {
  if ((NATIONAL_QUOTAS as readonly string[]).includes(row.quota)) return "NATIONAL";
  if (row.quota !== "STATE") return null; // management, NRI, ESIC, minority and other quotas: we do not know the student's status
  if (row.collegeStateId === homeStateId) return "HOME_STATE";
  if (row.collegeOwnership && OPEN_STATE_QUOTA_OWNERSHIP.has(row.collegeOwnership) && row.collegeStateCode && openStates.has(row.collegeStateCode)) return "OPEN_STATE";
  return null;
}

// ---- input --------------------------------------------------------------------------------------

export interface FinderInput {
  score?: number;
  rank?: number;
  category: NeetCategory;
  pwd?: boolean;
  homeStateSlug: string;
  budgetInr?: number;
  ownership?: ParsedOwnership[];
  stateSlugs?: string[];
  text?: string;
  cursor?: string;
}

const DICT_NS = "finder";
const DICT_TTL_SEC = 300;

/** Places the search box recognises. Cached for 5 minutes; states and countries change rarely. */
export async function loadDict(): Promise<ParseDict> {
  return cached(DICT_NS, "dict", DICT_TTL_SEC, async () => {
    const [states, countries] = await Promise.all([
      prisma.state.findMany({ select: { slug: true, name: true, aliases: true }, orderBy: { slug: "asc" } }),
      prisma.country.findMany({ select: { slug: true, name: true, aliases: true, nearIndia: true }, orderBy: { slug: "asc" } }),
    ]);
    return { states, countries };
  });
}

export async function parseForFinder(q: string) {
  const parsed = parseQuery(q, await loadDict());
  return withAbroadNote(parsed);
}

/** Abroad words are recognised, but this step gives India results only (D-280): say so instead of silently ignoring them. */
function withAbroadNote(p: ParsedQuery) {
  const abroad = p.filters.scope === "ABROAD";
  return { ...p, notes: abroad ? ["Colleges abroad are not in the College Finder yet: these results are Indian colleges only."] : [] };
}

const decodeCursor = (c: string | undefined) => {
  if (!c) return 0;
  const n = Number(Buffer.from(c, "base64url").toString("utf8"));
  if (!Number.isInteger(n) || n < 0 || n > 100_000) throw AppError.invalid("Please fix 1 thing below.", [{ path: "cursor", message: "This page link is not valid. Start the search again." }]);
  return n;
};
const encodeCursor = (n: number) => Buffer.from(String(n)).toString("base64url");

const fmt = (n: number) => new Intl.NumberFormat("en-IN").format(n);
const ROUND_WORDS: Record<string, string> = { ROUND_1: "round 1", ROUND_2: "round 2", ROUND_3: "round 3" };
const lakh = (inr: number) => (inr >= 10_000_000 ? `₹${+(inr / 10_000_000).toFixed(2)} crore` : `₹${+(inr / 100_000).toFixed(2)} lakh`);

// ---- search -------------------------------------------------------------------------------------

export async function searchFinder(input: FinderInput, unlockToken: string | null | undefined) {
  const fieldErrors: Array<{ path: string; message: string }> = [];
  if ((input.score === undefined) === (input.rank === undefined)) fieldErrors.push({ path: "score", message: "Enter either your NEET score or your All-India Rank (one of them)." });
  const home = await prisma.state.findUnique({ where: { slug: input.homeStateSlug.trim().toLowerCase() }, select: { id: true, slug: true, name: true, code: true } });
  if (!home) fieldErrors.push({ path: "homeStateSlug", message: "Pick your home state from the list." });
  if (fieldErrors.length) throw AppError.invalid(`Please fix ${fieldErrors.length === 1 ? "1 thing" : `${fieldErrors.length} things`} below.`, fieldErrors);
  const offset = decodeCursor(input.cursor);

  // ---- what the search box says; explicit fields win (plan §5.2) ----
  const parsed = input.text?.trim() ? withAbroadNote(parseQuery(input.text, await loadDict())) : null;
  const budgetInr = input.budgetInr ?? parsed?.filters.budgetInr;
  const ownership = input.ownership?.length ? input.ownership : parsed?.filters.ownership;
  const stateSlugs = input.stateSlugs?.length ? input.stateSlugs.map((s) => s.trim().toLowerCase()) : parsed?.filters.stateSlugs;
  const words = parsed?.words ?? [];

  const [freeCount, stretchPct, openStatesList, config] = await Promise.all([
    getSetting<number>("finder.freeResultsPerGroup"),
    getSetting<number>("finder.stretchPct"),
    getSetting<string[]>("finder.privateStateQuotaOpenStates"),
    getPublicSiteConfig(),
  ]);
  const d = config.disclaimers["NOT_GUARANTEED"]!;
  const meta = { disclaimer: { key: "NOT_GUARANTEED", version: d.version, text: d.text } };
  const openStates = new Set(openStatesList);
  const unlocked = verifyUnlockToken(unlockToken) !== null;

  // ---- the rows the student can use: regular rounds, their categories, PwD only if PwD ----
  const usableRows = {
    round: { in: [...COMPARED_ROUNDS] },
    quota: { in: [...NATIONAL_QUOTAS, "STATE"] },
    category: { in: usableCategories(input.category) },
    ...(input.pwd ? {} : { isPwd: false }),
  } satisfies Prisma.ClosingRankWhereInput;

  // Each list (counselling body, quota, category, PwD) counts in its own newest year: states publish at different times, so one
  // body's new year must not hide another's latest list, nor a category the new file does not have (D-298).
  const lists = await prisma.closingRank.groupBy({
    by: ["counsellingBodyId", "quota", "category", "isPwd"],
    where: { ...usableRows, college: { is: finderIndiaWhere } },
    _max: { year: true },
  });
  const latestLists = lists.map((l) => ({ counsellingBodyId: l.counsellingBodyId, quota: l.quota, category: l.category, isPwd: l.isPwd, year: l._max.year! }));
  const closingYear = latestLists.length ? Math.max(...latestLists.map((l) => l.year)) : null;

  // ---- the student's rank range ----
  let rankRange: RankRange | null = null;
  let basisYear: number | null = null;
  let outcome: "OK" | "BELOW_CUTOFF" | "NO_RANK_DATA" = "OK";
  if (input.rank !== undefined) {
    rankRange = { from: input.rank, to: input.rank };
  } else {
    const rank = await rankForScore(input.score!, input.category, input.pwd ?? false, closingYear);
    basisYear = rank.year;
    if (rank.outcome === "BELOW_CUTOFF") outcome = "BELOW_CUTOFF";
    else if (!rank.allIndiaRank) outcome = "NO_RANK_DATA";
    else rankRange = rank.allIndiaRank;
  }

  const student = { rankRange, basisYear, rankGiven: input.rank !== undefined, category: input.category, pwd: input.pwd ?? false, homeState: { slug: home!.slug, name: home!.name } };
  const empty = { items: [] as Array<Static<typeof FinderItemSchema>>, totalMatched: 0, locked: 0, nextCursor: null as string | null, closingRankYear: closingYear };
  const interpretation = { interpretedAs: parsed?.interpretedAs ?? [], unparsed: parsed?.unparsed ?? [], notes: parsed?.notes ?? [] };
  if (!rankRange || closingYear === null) return { outcome, student, india: empty, ...interpretation, meta };

  const collegeFilter: Prisma.CollegeWhereInput[] = [finderIndiaWhere];
  if (ownership?.length) collegeFilter.push({ ownership: { in: ownershipsOf(ownership) } });
  if (stateSlugs?.length) collegeFilter.push({ state: { is: { slug: { in: stateSlugs } } } });
  const rows = await prisma.closingRank.findMany({
    where: {
      ...usableRows,
      OR: latestLists,
      college: { is: { AND: collegeFilter } },
    },
    select: {
      collegeId: true, year: true, quota: true, quotaLabel: true, category: true, categoryLabel: true, isPwd: true, round: true, closingRank: true,
      counsellingBody: { select: { code: true, name: true } },
      college: { select: { stateId: true, ownership: true, state: { select: { code: true } } } },
    },
  });

  // Per college, the usable row with the highest closing rank: the student's best chance (max over rounds 1-3 and seat types).
  type Row = (typeof rows)[number] & { route: "NATIONAL" | "HOME_STATE" | "OPEN_STATE" };
  const best = new Map<string, Row>();
  for (const r of rows) {
    const route = seatRoute({ quota: r.quota, collegeStateId: r.college.stateId, collegeStateCode: r.college.state?.code ?? null, collegeOwnership: r.college.ownership }, home!.id, openStates);
    if (!route) continue;
    const cur = best.get(r.collegeId);
    if (!cur || r.closingRank > cur.closingRank || (r.closingRank === cur.closingRank && r.round > cur.round)) best.set(r.collegeId, { ...r, route });
  }

  const colleges = best.size
    ? await prisma.college.findMany({
        where: { id: { in: [...best.keys()] } },
        select: {
          id: true, slug: true, name: true, shortName: true, city: true, ownership: true, status: true, totalCourseFeeInr: true,
          state: { select: { slug: true, name: true } }, indiaProfile: { select: { mbbsSeats: true } },
        },
      })
    : [];

  type Item = { fit: Fit; closing: number; name: string; id: string; payload: Static<typeof FinderItemSchema> };
  const items: Item[] = [];
  for (const c of colleges) {
    const r = best.get(c.id)!;
    const hay = `${c.name} ${c.shortName ?? ""} ${c.city}`.toLowerCase();
    if (words.length && !words.every((w) => hay.includes(w))) continue;
    if (budgetInr !== undefined && c.totalCourseFeeInr !== null && c.totalCourseFeeInr > budgetInr) continue;
    const fit = fitOf(r.closingRank, rankRange, stretchPct);
    if (!fit) continue;

    const reasons: Array<{ code: string; text: string }> = [];
    const where = `${r.counsellingBody.code} ${r.year}, ${ROUND_WORDS[r.round] ?? r.round}`;
    if (fit === "LIKELY") reasons.push({ code: "CLOSING_RANK_ABOVE_YOUR_RANGE", text: `Last closing rank was AIR ${fmt(r.closingRank)} (${where}), higher than your likely rank.` });
    if (fit === "CLOSE") reasons.push({ code: "CLOSING_RANK_IN_YOUR_RANGE", text: `Last closing rank was AIR ${fmt(r.closingRank)} (${where}), inside your likely rank range: a close call, keep it as a backup.` });
    if (fit === "STRETCH") reasons.push({ code: "CLOSING_RANK_JUST_BELOW_YOUR_RANGE", text: `Last closing rank was AIR ${fmt(r.closingRank)} (${where}), a little better than your likely rank: a stretch.` });
    if (basisYear !== null && basisYear !== r.year) reasons.push({ code: "NEET_YEAR_DIFFERS", text: `Your likely rank comes from NEET ${basisYear} data and this closing rank is from ${r.year}, so treat the match as an estimate.` });
    if (r.category === "OPEN") reasons.push({ code: "OPEN_TO_ALL_CATEGORIES", text: "These seats have no category: open to every student." });
    else if (r.category === "GENERAL" && input.category !== "GENERAL") reasons.push({ code: "GENERAL_SEAT", text: `Compared with the General (open merit) seats, which ${input.category} students can also take.` });
    if (r.route === "HOME_STATE") reasons.push({ code: "HOME_STATE_QUOTA", text: `State-quota seat in your home state, ${home!.name}.` });
    if (r.route === "OPEN_STATE") reasons.push({ code: "STATE_QUOTA_OPEN_TO_ALL_STATES", text: "Private colleges here take students from every state in state counselling. Check the eligibility rules in the official bulletin." });
    if (c.totalCourseFeeInr === null) reasons.push({ code: "FEES_NOT_CHECKED_YET", text: "Fees not checked yet." });
    else if (budgetInr !== undefined) reasons.push({ code: "FITS_BUDGET", text: `Whole-course fee ${lakh(c.totalCourseFeeInr)}, within your budget.` });
    if (c.status !== "READY") reasons.push({ code: "DETAILS_BEING_CHECKED", text: "Our team is still checking this college's details." });

    items.push({
      fit,
      closing: r.closingRank,
      name: c.name,
      id: c.id,
      payload: {
        college: {
          slug: c.slug, name: c.name, shortName: c.shortName, city: c.city, state: c.state, ownership: c.ownership,
          detailLevel: c.status === "READY" ? ("FULL" as const) : ("BASIC" as const), totalCourseFeeInr: c.totalCourseFeeInr, mbbsSeats: c.indiaProfile?.mbbsSeats ?? null,
        },
        fit,
        compared: {
          year: r.year, counsellingBody: r.counsellingBody, quota: r.quota, quotaLabel: r.quotaLabel, category: r.category, categoryLabel: r.categoryLabel,
          isPwd: r.isPwd, round: r.round, closingRank: r.closingRank,
        },
        reasons,
      },
    });
  }

  // STRETCH only when nothing is LIKELY or CLOSE (plan §5.2).
  const shown = items.some((i) => i.fit !== "STRETCH") ? items.filter((i) => i.fit !== "STRETCH") : items;
  // Within LIKELY and CLOSE: the most sought-after college first (lowest closing rank): the best seats this student can still get,
  // rather than colleges that admitted ranks far below theirs. Within STRETCH: the nearest miss first (D-282).
  shown.sort((a, b) => FIT_ORDER[a.fit] - FIT_ORDER[b.fit] || (a.fit === "STRETCH" ? b.closing - a.closing : a.closing - b.closing) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  // Gating: without a valid unlock token only the first `freeCount` are sent; the rest are counted, never sent (plan §5.2).
  let page: Item[];
  let nextCursor: string | null = null;
  let locked = 0;
  if (unlocked) {
    page = shown.slice(offset, offset + PAGE_SIZE);
    if (offset + PAGE_SIZE < shown.length) nextCursor = encodeCursor(offset + PAGE_SIZE);
  } else {
    page = shown.slice(0, freeCount);
    locked = Math.max(0, shown.length - freeCount);
  }

  return {
    outcome,
    student,
    india: { items: page.map((i) => i.payload), totalMatched: shown.length, locked, nextCursor, closingRankYear: closingYear },
    ...interpretation,
    meta,
  };
}

/**
 * Rank range for a score, on the same year's scale as the newest closing ranks when that year has score counts. Otherwise the newest
 * year that has them: NTA published none for some years (NEET 2025), and such a year can be published without being usable here.
 */
async function rankForScore(score: number, category: NeetCategory, pwd: boolean, preferYear: number | null) {
  const { years } = await getDataSources();
  const year = years.find((y) => y.year === preferYear && y.rankData)?.year;
  return (await getRank({ score, category, pwd, ...(year === undefined ? {} : { year }) })).result;
}
