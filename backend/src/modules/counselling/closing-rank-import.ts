// Bulk upload of CLOSING RANKS (Phase 5b): one row per college, year, counselling body, quota, category, PwD and round.
//
// planClosingRows  -> what the file would do (preview; writes nothing)
// applyClosingPlan -> does it, inside the caller's transaction
//
// Same rules as the admin API (closing-rank.rules.ts). Like fees, a row replaces the stored row with the same key; nothing is
// ever deleted by an upload. Sources are matched by web address or title; a new web address creates the source on save.
import type { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { slugify } from "../../lib/slug";
import { blankItem, buildPlan, type Plan, type PlanChange, type PlanItem } from "../imports/plan";
import { parseCheckedDate, parseHttpUrl, parseWholeNumber, type Spec } from "../imports/table";
import {
  appearedWarning, parseCategory, parseQuota, parseRound, quotaBodyCheck, quotaKeyOf, RANK_MAX, ROUND_HINT, roundDropWarning, roundName,
  UNMAPPED_CATEGORY_WARNING, YEAR_MIN, yearMax, type Category, type Quota, type Round,
} from "./closing-rank.rules";

export type ClosingField =
  | "slug" | "college" | "state" | "body" | "year" | "quota" | "category" | "pwd" | "round"
  | "closingRank" | "closingScore" | "stateRank" | "seats" | "sourceTitle" | "sourceUrl" | "checked";

export const CLOSING_SHEETS = ["Closing ranks", "Closing rank", "Cutoffs", "Sheet1"] as const;
export const CLOSING_SPEC: Spec<ClosingField> = {
  slug: ["slug", "college slug", "web address"],
  college: ["college", "college name", "institute", "institute name", "name of college", "allotted institute"],
  state: ["state", "college state"],
  body: ["counselling body", "counselling", "counselling authority", "authority", "body"],
  year: ["year", "counselling year", "neet year", "session"],
  quota: ["quota", "allotted quota", "seat quota"],
  category: ["category", "allotted category", "seat category", "cat"],
  pwd: ["pwd", "ph", "pwbd", "pwd seat"],
  round: ["round", "counselling round"],
  closingRank: ["closing rank", "closing air", "air", "all india rank", "closing all india rank", "last rank", "neet air", "rank"],
  closingScore: ["closing score", "closing marks", "score", "marks", "neet score", "neet marks"],
  stateRank: ["state rank", "state merit rank", "merit rank", "closing state rank"],
  seats: ["seats", "seat count", "no of seats", "number of seats"],
  sourceTitle: ["source", "source title"],
  sourceUrl: ["source url", "source link", "url", "link"],
  checked: ["checked on", "checked at", "checked", "date checked", "as of"],
};
export const closingHeaderOk = (found: ReadonlySet<ClosingField>) =>
  (found.has("college") || found.has("slug")) && found.has("body") && found.has("year") && found.has("quota") && found.has("round") && found.has("closingRank");
export const CLOSING_NEEDS = 'the columns "College" (or "Slug"), "Counselling body", "Year", "Quota", "Round" and "Closing rank" (a missing or empty "Category" means the seat is open to all students)';

export type ClosingRow = { line: number; v: Partial<Record<ClosingField, string>> };

export interface ClosingApply {
  key: { collegeId: string; year: number; counsellingBodyId: string; quota: Quota; quotaKey: string; categoryLabel: string; isPwd: boolean; round: Round };
  quotaLabel: string | null;
  category: Category | null;
  closingRank: number;
  closingScore: number | null;
  stateRank: number | null;
  seats: number | null;
  sourceId: string | null;
  newSource: { url: string; title: string } | null;
  /** null = the day the file is saved. */
  checkedAt: Date | null;
}

const normUrl = (u: string) => {
  try { return new URL(u).toString(); } catch { return u; }
};
const sameDay = (a: Date | null, b: Date | null) => (a && b ? a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10) : false);
const keyOf = (k: ClosingApply["key"]) => [k.collegeId, k.year, k.counsellingBodyId, k.quota, k.quotaKey, k.categoryLabel.toLowerCase(), k.isPwd, k.round].join("|");
const yes = (s: string) => /^(y|yes|true|1|pwd|ph)$/i.test(s.trim());
const no = (s: string) => /^(n|no|false|0|-|)$/i.test(s.trim());
const intText = (s: string) => s.replace(/[,\s]/g, "");

function parseOptionalInt(label: string, s: string | undefined, min: number, max: number) {
  if (!s || !s.trim()) return { ok: true as const, value: null };
  return parseWholeNumber(label, intText(s), min, max);
}

export async function planClosingRows(rows: ClosingRow[]): Promise<Plan<ClosingApply>> {
  const [colleges, bodies, sources, existing, years] = await Promise.all([
    prisma.college.findMany({ select: { id: true, slug: true, name: true, kind: true, state: { select: { name: true, code: true } } } }),
    prisma.counsellingBody.findMany({ select: { id: true, code: true, name: true, level: true } }),
    prisma.source.findMany({ select: { id: true, title: true, url: true } }),
    prisma.closingRank.findMany(),
    prisma.neetExamYear.findMany({ select: { year: true, appeared: true } }),
  ]);
  const bySlug = new Map(colleges.map((c) => [c.slug, c]));
  const byName = new Map<string, typeof colleges>();
  for (const c of colleges) {
    const k = c.name.trim().toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const bodyByCode = new Map(bodies.map((b) => [b.code.toLowerCase(), b]));
  const bodyByName = new Map(bodies.map((b) => [b.name.trim().toLowerCase(), b]));
  const sourceByUrl = new Map(sources.filter((s) => s.url).map((s) => [normUrl(s.url!), s]));
  const sourceByTitle = new Map(sources.map((s) => [s.title.trim().toLowerCase(), s]));
  const stored = new Map(existing.map((r) => [keyOf({ ...r, quota: r.quota as Quota, round: r.round as Round }), r]));
  const appeared = new Map(years.map((y) => [y.year, y.appeared]));
  const seen = new Map<string, number>(); // key -> line
  // Ranks per (college, year, body, quota, category, PwD) from the file and the database, for the round-drop check.
  const roundsOf = new Map<string, Array<{ round: Round; closingRank: number; line?: number }>>();
  for (const r of existing) {
    const g = [r.collegeId, r.year, r.counsellingBodyId, r.quota, r.quotaKey, r.categoryLabel.toLowerCase(), r.isPwd].join("|");
    roundsOf.set(g, [...(roundsOf.get(g) ?? []), { round: r.round as Round, closingRank: r.closingRank }]);
  }
  const knownCodes = bodies.map((b) => b.code).sort().join(", ");

  const items = rows.map(({ line, v }): PlanItem<ClosingApply> => {
    const item: PlanItem<ClosingApply> = { ...blankItem(line, v.college ?? v.slug ?? ""), apply: null };
    const fail = (message: string): PlanItem<ClosingApply> => ({ ...item, action: "ERROR", message });

    // ---- which college ----
    let college: (typeof colleges)[number] | undefined;
    if (v.slug) {
      college = bySlug.get(v.slug.trim().toLowerCase());
      if (!college) return fail(`There is no college with the web address "${v.slug}".`);
    } else if (v.college) {
      let hits = byName.get(v.college.trim().toLowerCase()) ?? [];
      if (hits.length > 1 && v.state) hits = hits.filter((c) => c.state && (slugify(c.state.name) === slugify(v.state!) || c.state.code.toLowerCase() === v.state!.trim().toLowerCase()));
      if (hits.length === 0) return fail(`There is no college named "${v.college}". Add it first (as a college, or upload it as a college list), or check the spelling.`);
      if (hits.length > 1) return fail(`More than one college is named "${v.college}". Add a State column, or use the Slug column.`);
      college = hits[0];
    } else return fail("College is empty.");
    const c = college!;
    if (c.kind !== "INDIA") return fail(`${c.name} is a foreign college. Closing ranks are only for Indian colleges.`);
    const base = { ...item, label: c.name, slug: c.slug, targetId: c.id };

    // ---- values ----
    const problems: string[] = [];
    const warnings: string[] = [];
    const bodyText = v.body?.trim() ?? "";
    const body = bodyByCode.get(bodyText.toLowerCase()) ?? bodyByName.get(bodyText.toLowerCase());
    if (!bodyText) problems.push("Counselling body is empty.");
    else if (!body) problems.push(`Counselling body "${bodyText}" is not known. Use one of: ${knownCodes || "(none yet)"}, or add it under Counselling bodies first.`);

    const yearP = v.year ? parseWholeNumber("Year", intText(v.year), YEAR_MIN, yearMax()) : null;
    if (!yearP) problems.push("Year is empty.");
    else if (!yearP.ok) problems.push(yearP.message);

    const quotaP = v.quota?.trim() ? parseQuota(v.quota) : null;
    if (!quotaP) problems.push("Quota is empty.");

    // An empty category means the seat has none: open to every student (D-269).
    const catP = parseCategory(v.category ?? "");

    let isPwd = catP.pwd;
    if (v.pwd !== undefined && v.pwd.trim() !== "") {
      if (yes(v.pwd)) isPwd = true;
      else if (no(v.pwd)) isPwd = isPwd || false;
      else problems.push(`PwD "${v.pwd}" must be Yes or No.`);
    }

    const round = v.round?.trim() ? parseRound(v.round) : null;
    if (!v.round?.trim()) problems.push("Round is empty.");
    else if (!round) problems.push(`Round "${v.round}" is not recognised. ${ROUND_HINT}`);

    const rankP = v.closingRank?.trim() ? parseWholeNumber("Closing rank", intText(v.closingRank), 1, RANK_MAX) : null;
    if (!rankP) problems.push("Closing rank is empty. It must be the All-India Rank of the last seat allotted.");
    else if (!rankP.ok) problems.push(rankP.message);
    const scoreP = parseOptionalInt("Closing score", v.closingScore, -180, 720);
    if (!scoreP.ok) problems.push(scoreP.message);
    const stateRankP = parseOptionalInt("State rank", v.stateRank, 1, RANK_MAX);
    if (!stateRankP.ok) problems.push(stateRankP.message);
    const seatsP = parseOptionalInt("Seats", v.seats, 0, 10_000);
    if (!seatsP.ok) problems.push(seatsP.message);
    const checkedP = v.checked ? parseCheckedDate("Checked on", v.checked) : null;
    if (checkedP && !checkedP.ok) problems.push(checkedP.message);
    const urlP = v.sourceUrl ? parseHttpUrl("Source URL", v.sourceUrl) : null;
    if (urlP && !urlP.ok) problems.push(urlP.message);

    if (body && quotaP) {
      const qb = quotaBodyCheck(quotaP.quota, body.level, body.name);
      if (qb.error) problems.push(qb.error);
      if (qb.warning) warnings.push(qb.warning);
    }
    if (problems.length) return { ...base, action: "ERROR", message: problems.join(" ") };

    const year = (yearP as { value: number }).value;
    const closingRank = (rankP as { value: number }).value;

    // ---- source (required) ----
    let sourceId: string | null = null;
    let newSource: ClosingApply["newSource"] = null;
    const url = urlP && urlP.ok ? normUrl(urlP.value) : null;
    const hit = (url && sourceByUrl.get(url)) || (v.sourceTitle ? sourceByTitle.get(v.sourceTitle.trim().toLowerCase()) : undefined);
    if (hit) sourceId = hit.id;
    else if (url) newSource = { url, title: (v.sourceTitle?.trim() || new URL(url).hostname).slice(0, 200) };
    else if (v.sourceTitle) return { ...base, action: "ERROR", message: `Source "${v.sourceTitle}" is not in the sources list. Add it under Sources, or give its Source URL so it can be added when you save.` };
    else return { ...base, action: "ERROR", message: "Every closing rank needs its source. Add a Source URL (the official allotment list) or a Source title from the sources list." };

    const key: ClosingApply["key"] = { collegeId: c.id, year, counsellingBodyId: body!.id, quota: quotaP!.quota, quotaKey: quotaKeyOf(quotaP!.quota, quotaP!.label), categoryLabel: catP.label, isPwd, round: round! };
    const k = keyOf(key);
    const dupLine = seen.get(k);
    if (dupLine !== undefined) return { ...base, action: "ERROR", message: `This row repeats row ${dupLine} (same college, year, body, quota and quota label, category, PwD and round). Remove one of them.` };
    seen.set(k, line);

    if (!catP.category) warnings.push(UNMAPPED_CATEGORY_WARNING(catP.label));
    const aw = appearedWarning(closingRank, year, appeared.get(year));
    if (aw) warnings.push(aw);
    const group = [c.id, year, body!.id, key.quota, key.quotaKey, key.categoryLabel.toLowerCase(), isPwd].join("|");
    const peers = (roundsOf.get(group) ?? []).filter((p) => p.round !== key.round);
    const rw = roundDropWarning({ round: key.round, closingRank }, peers);
    if (rw) warnings.push(rw);
    roundsOf.set(group, [...(roundsOf.get(group) ?? []).filter((p) => p.round !== key.round), { round: key.round, closingRank, line }]);

    const a: ClosingApply = {
      key, quotaLabel: quotaP!.label, category: catP.category, closingRank,
      closingScore: scoreP.ok ? scoreP.value : null, stateRank: stateRankP.ok ? stateRankP.value : null, seats: seatsP.ok ? seatsP.value : null,
      sourceId, newSource, checkedAt: checkedP && checkedP.ok ? checkedP.value : null,
    };
    const detail = `${year} ${body!.code}, ${quotaP!.label ?? key.quota.replace(/_/g, " ").toLowerCase()}, ${catP.label}${isPwd ? " PwD" : ""}, ${roundName(key.round)}: AIR ${closingRank.toLocaleString("en-IN")}`;
    const ready = { ...base, label: `${c.name}, ${year} ${roundName(key.round)}`, detail, warnings, apply: a };

    const old = stored.get(k);
    if (!old) return { ...ready, action: "CREATE", message: null };
    a.key.categoryLabel = old.categoryLabel; // same row even if the file spells the label in another case
    const changes: PlanChange[] = [];
    const diff = (field: string, cur: unknown, up: unknown) => {
      const cs = cur == null ? null : String(cur);
      const us = up == null ? null : String(up);
      if (cs !== us) changes.push({ field, current: cs, uploaded: us });
    };
    diff("closing rank", old.closingRank, closingRank);
    diff("closing score", old.closingScore, a.closingScore);
    diff("state rank", old.stateRank, a.stateRank);
    diff("seats", old.seats, a.seats);
    diff("category", old.category, a.category);
    diff("quota label", old.quotaLabel, a.quotaLabel);
    if (sourceId && sourceId !== old.sourceId) changes.push({ field: "source", current: "another source", uploaded: hit?.title ?? null });
    if (newSource) changes.push({ field: "source", current: "another source", uploaded: newSource.title });
    if (a.checkedAt && !sameDay(a.checkedAt, old.checkedAt)) changes.push({ field: "checked on", current: old.checkedAt.toISOString().slice(0, 10), uploaded: a.checkedAt.toISOString().slice(0, 10) });
    if (!changes.length) return { ...ready, action: "UNCHANGED", message: null, apply: null };
    return { ...ready, action: "UPDATE", changes, message: `Replaces the stored closing rank: ${changes.map((ch) => ch.field).join(", ")} changes.` };
  });

  return buildPlan(items, (i) => i.label.replace(/, \d{4} .*$/, ""));
}

/** Saves the plan inside the caller's transaction. */
export async function applyClosingPlan(tx: Prisma.TransactionClient, plan: Plan<ClosingApply>, createdById: string | null): Promise<{ created: number; updated: number; colleges: number; sourcesCreated: number }> {
  const todo = plan.items.filter((i) => i.apply && (i.action === "CREATE" || i.action === "UPDATE"));
  const sourceIds = new Map<string, string>();
  let sourcesCreated = 0;
  for (const i of todo) {
    const ns = i.apply!.newSource;
    if (!ns || sourceIds.has(ns.url)) continue;
    const existing = await tx.source.findFirst({ where: { url: ns.url }, select: { id: true } });
    if (existing) sourceIds.set(ns.url, existing.id);
    else {
      const s = await tx.source.create({ data: { kind: "OTHER", title: ns.title, url: ns.url, notes: "Added by bulk closing-rank upload.", createdById } });
      sourceIds.set(ns.url, s.id);
      sourcesCreated++;
    }
  }
  const now = new Date();
  let created = 0;
  let updated = 0;
  for (const i of todo) {
    const a = i.apply!;
    const data = {
      quotaLabel: a.quotaLabel, category: a.category, closingRank: a.closingRank, closingScore: a.closingScore, stateRank: a.stateRank, seats: a.seats,
      sourceId: a.sourceId ?? sourceIds.get(a.newSource!.url)!, checkedAt: a.checkedAt ?? now,
    };
    await tx.closingRank.upsert({
      where: { collegeId_year_counsellingBodyId_quota_quotaKey_categoryLabel_isPwd_round: a.key },
      update: data,
      create: { ...a.key, ...data, createdById },
    });
    if (i.action === "CREATE") created++; else updated++;
  }
  return { created, updated, colleges: new Set(todo.map((i) => i.apply!.key.collegeId)).size, sourcesCreated };
}
