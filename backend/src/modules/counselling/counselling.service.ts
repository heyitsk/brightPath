import type { Prisma } from "../../generated/prisma/client";
import { audit, type AuditActor } from "../../lib/audit";
import { AppError, type FieldError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { fail } from "../college/college.service";
import { pageWhere } from "../college/college.public.service";
import { parsePastDate } from "../reference/reference.schemas";
import { getPublicSiteConfig } from "../site/site.service";
import {
  appearedWarning, parseCategory, QUOTA_ORDER, quotaBodyCheck, quotaKeyOf, rangeProblems, ROUND_ORDER, roundDropWarning, UNMAPPED_CATEGORY_WARNING,
  type Category, type Level, type Quota, type Round,
} from "./closing-rank.rules";

// Counselling bodies and closing ranks (Phase 5b). Staff write through /admin/...; the public reads READY India colleges only.

const P2002 = (e: unknown) => (e as { code?: string }).code === "P2002";
const P2003 = (e: unknown) => (e as { code?: string }).code === "P2003";
const iso = (d: Date) => d.toISOString();

// ---- counselling bodies ----------------------------------------------------------------------------

export interface BodyInput {
  code?: string;
  name?: string;
  level?: Level;
  stateId?: string | null;
  website?: string | null;
}

const bodyInclude = { state: { select: { id: true, slug: true, name: true } }, _count: { select: { closingRanks: true } } } satisfies Prisma.CounsellingBodyInclude;
type BodyRow = Prisma.CounsellingBodyGetPayload<{ include: typeof bodyInclude }>;

const bodyDto = (b: BodyRow) => ({
  id: b.id, code: b.code, name: b.name, level: b.level, state: b.state, website: b.website,
  closingRankCount: b._count.closingRanks, createdAt: iso(b.createdAt), updatedAt: iso(b.updatedAt),
});

export async function listBodies() {
  const rows = await prisma.counsellingBody.findMany({ include: bodyInclude, orderBy: [{ level: "asc" }, { name: "asc" }] });
  return { items: rows.map(bodyDto) };
}

async function checkBody(input: BodyInput, current?: { level: Level; stateId: string | null }) {
  const errors: FieldError[] = [];
  if (input.code !== undefined && !/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(input.code.trim().toUpperCase())) {
    errors.push({ path: "code", message: "Use 2 to 30 letters, digits or hyphens, e.g. MCC or UP-DGME." });
  }
  if (input.name !== undefined && !input.name.trim()) errors.push({ path: "name", message: "This cannot be empty." });
  const level = input.level ?? current?.level;
  const stateId = input.stateId !== undefined ? input.stateId : current?.stateId ?? null;
  if (level === "STATE" && !stateId) errors.push({ path: "stateId", message: "A state counselling body needs its state." });
  if (level === "CENTRAL" && stateId) errors.push({ path: "stateId", message: "A central counselling body has no state. Leave it empty." });
  if (stateId && input.stateId !== undefined && !(await prisma.state.findUnique({ where: { id: stateId }, select: { id: true } }))) {
    errors.push({ path: "stateId", message: "There is no state with this id." });
  }
  if (errors.length) fail(errors);
}

export async function createBody(actor: AuditActor, input: Required<Pick<BodyInput, "code" | "name" | "level">> & BodyInput) {
  await checkBody(input);
  const data = { code: input.code.trim().toUpperCase(), name: input.name.trim(), level: input.level, stateId: input.stateId ?? null, website: input.website ?? null };
  try {
    return await prisma.$transaction(async (tx) => {
      const b = await tx.counsellingBody.create({ data, include: bodyInclude });
      await audit(tx, { actor, action: "counselling-body.create", entityType: "CounsellingBody", entityId: b.id, after: data });
      return bodyDto(b);
    });
  } catch (e) {
    if (P2002(e)) throw AppError.conflict(`A counselling body with the code ${data.code} already exists.`);
    throw e;
  }
}

export async function updateBody(actor: AuditActor, id: string, input: BodyInput) {
  const cur = await prisma.counsellingBody.findUnique({ where: { id } });
  if (!cur) throw AppError.notFound("Counselling body not found.");
  await checkBody(input, cur);
  const data: Prisma.CounsellingBodyUncheckedUpdateInput = {
    ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.level !== undefined ? { level: input.level } : {}),
    ...(input.stateId !== undefined ? { stateId: input.stateId } : {}),
    ...(input.website !== undefined ? { website: input.website } : {}),
  };
  try {
    return await prisma.$transaction(async (tx) => {
      const b = await tx.counsellingBody.update({ where: { id }, data, include: bodyInclude });
      await audit(tx, { actor, action: "counselling-body.update", entityType: "CounsellingBody", entityId: id, before: cur, after: data });
      return bodyDto(b);
    });
  } catch (e) {
    if (P2002(e)) throw AppError.conflict(`A counselling body with the code ${String(data.code)} already exists.`);
    throw e;
  }
}

export async function deleteBody(actor: AuditActor, id: string) {
  const cur = await prisma.counsellingBody.findUnique({ where: { id } });
  if (!cur) throw AppError.notFound("Counselling body not found.");
  try {
    await prisma.$transaction(async (tx) => {
      await tx.counsellingBody.delete({ where: { id } });
      await audit(tx, { actor, action: "counselling-body.delete", entityType: "CounsellingBody", entityId: id, before: cur });
    });
  } catch (e) {
    if (P2003(e)) throw AppError.conflict("Closing ranks still refer to this counselling body, so it cannot be deleted.");
    throw e;
  }
}

// ---- closing ranks (admin) -------------------------------------------------------------------------

export interface ClosingRankInput {
  counsellingBodyId: string;
  year: number;
  quota: Quota;
  quotaLabel?: string | null;
  /** Omit to work it out from `categoryLabel`; null = not one of the 5 national categories. */
  category?: Category | null;
  categoryLabel: string;
  isPwd?: boolean;
  round: Round;
  closingRank: number;
  closingScore?: number | null;
  stateRank?: number | null;
  seats?: number | null;
  sourceId?: string | null;
  /** A source to use (found by web address, or created) when `sourceId` is not given. */
  source?: { url: string; title?: string | null } | null;
  checkedAt?: string | null;
}

const rankInclude = {
  counsellingBody: { select: { id: true, code: true, name: true, level: true } },
  source: { select: { id: true, title: true, url: true } },
} satisfies Prisma.ClosingRankInclude;
type RankRow = Prisma.ClosingRankGetPayload<{ include: typeof rankInclude }>;

const rankDto = (r: RankRow) => ({
  id: r.id, collegeId: r.collegeId, year: r.year, counsellingBody: r.counsellingBody,
  quota: r.quota, quotaLabel: r.quotaLabel, category: r.category, categoryLabel: r.categoryLabel, isPwd: r.isPwd, round: r.round,
  closingRank: r.closingRank, closingScore: r.closingScore, stateRank: r.stateRank, seats: r.seats,
  source: r.source, checkedAt: iso(r.checkedAt), createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
});

const sortRows = <T extends { year: number; quota: Quota; categoryLabel: string; isPwd: boolean; round: Round }>(rows: T[]) =>
  rows.sort((a, b) =>
    b.year - a.year || QUOTA_ORDER[a.quota] - QUOTA_ORDER[b.quota] || a.categoryLabel.localeCompare(b.categoryLabel) ||
    Number(a.isPwd) - Number(b.isPwd) || ROUND_ORDER[a.round] - ROUND_ORDER[b.round]);

async function indiaCollege(collegeId: string) {
  const c = await prisma.college.findUnique({ where: { id: collegeId }, select: { id: true, kind: true, name: true } });
  if (!c) throw AppError.notFound("College not found.");
  if (c.kind !== "INDIA") fail([{ path: "collegeId", message: "Closing ranks are only for Indian colleges. Foreign colleges admit on NEET qualification, not rank." }]);
  return c;
}

interface Normalised {
  data: Omit<Prisma.ClosingRankUncheckedCreateInput, "collegeId" | "sourceId" | "createdById"> & { sourceId: string | null };
  newSource: { url: string; title: string } | null;
  warnings: string[];
}

/** Validates a full row and works out category, PwD, labels and the source. Throws 422 with every field problem at once. */
async function normalise(collegeId: string, input: ClosingRankInput, excludeId?: string): Promise<Normalised> {
  const errors: FieldError[] = rangeProblems(input);
  const warnings: string[] = [];

  const body = await prisma.counsellingBody.findUnique({ where: { id: input.counsellingBodyId } });
  if (!body) errors.push({ path: "counsellingBodyId", message: "There is no counselling body with this id." });

  const parsed = parseCategory(input.categoryLabel);
  if (!parsed.label) errors.push({ path: "categoryLabel", message: "Enter the category as the list shows it, e.g. OBC or MBC/DNC." });
  const category = input.category !== undefined ? input.category : parsed.category;
  if (category === null && parsed.label) warnings.push(UNMAPPED_CATEGORY_WARNING(parsed.label));
  const isPwd = input.isPwd ?? parsed.pwd;

  const quotaLabel = input.quotaLabel?.trim() || null;
  if (input.quota === "OTHER" && !quotaLabel) errors.push({ path: "quotaLabel", message: "Say which quota this is, as the list names it." });
  if (body) {
    const qb = quotaBodyCheck(input.quota, body.level, body.name);
    if (qb.error) errors.push({ path: "quota", message: qb.error });
    if (qb.warning) warnings.push(qb.warning);
  }

  let sourceId: string | null = input.sourceId ?? null;
  let newSource: Normalised["newSource"] = null;
  if (sourceId) {
    if (!(await prisma.source.findUnique({ where: { id: sourceId }, select: { id: true } }))) errors.push({ path: "sourceId", message: "There is no source with this id." });
  } else if (input.source?.url) {
    let url: string;
    try {
      const u = new URL(input.source.url.trim());
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
      url = u.toString();
      const hit = await prisma.source.findFirst({ where: { url }, select: { id: true } });
      if (hit) sourceId = hit.id;
      else newSource = { url, title: (input.source.title?.trim() || u.hostname).slice(0, 200) };
    } catch {
      errors.push({ path: "source.url", message: "Enter a full web address starting with https://." });
    }
  } else {
    errors.push({ path: "sourceId", message: "Every closing rank needs its source: pick one, or give the web address of the official list." });
  }

  let checkedAt = new Date();
  if (input.checkedAt) {
    try { checkedAt = parsePastDate("checkedAt", input.checkedAt); } catch (e) { errors.push(...((e as AppError).fields ?? [])); }
  }
  if (errors.length) fail(errors);

  const quotaKey = quotaKeyOf(input.quota, quotaLabel);
  const key = { collegeId, year: input.year, counsellingBodyId: input.counsellingBodyId, quota: input.quota, quotaKey, categoryLabel: parsed.label, isPwd, round: input.round };
  const dup = await prisma.closingRank.findUnique({ where: { collegeId_year_counsellingBodyId_quota_quotaKey_categoryLabel_isPwd_round: key }, select: { id: true } });
  if (dup && dup.id !== excludeId) throw AppError.conflict(`This college already has a ${input.year} closing rank for the same counselling body, quota (and quota label), category, PwD and round (row ${dup.id}). Edit that row instead.`);

  // Sanity checks that only warn.
  const exam = await prisma.neetExamYear.findUnique({ where: { year: input.year }, select: { appeared: true } });
  const aw = appearedWarning(input.closingRank, input.year, exam?.appeared);
  if (aw) warnings.push(aw);
  const siblings = await prisma.closingRank.findMany({
    where: { collegeId, year: input.year, counsellingBodyId: input.counsellingBodyId, quota: input.quota, quotaKey, categoryLabel: parsed.label, isPwd, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { round: true, closingRank: true },
  });
  const rw = roundDropWarning({ round: input.round, closingRank: input.closingRank }, siblings);
  if (rw) warnings.push(rw);

  return {
    data: {
      counsellingBodyId: input.counsellingBodyId, year: input.year, quota: input.quota, quotaLabel, quotaKey, category, categoryLabel: parsed.label, isPwd, round: input.round,
      closingRank: input.closingRank, closingScore: input.closingScore ?? null, stateRank: input.stateRank ?? null, seats: input.seats ?? null,
      checkedAt, sourceId,
    },
    newSource,
    warnings,
  };
}

async function resolveSource(tx: Prisma.TransactionClient, n: Normalised, createdById: string): Promise<string> {
  if (n.data.sourceId) return n.data.sourceId;
  const ns = n.newSource!;
  const existing = await tx.source.findFirst({ where: { url: ns.url }, select: { id: true } });
  if (existing) return existing.id;
  const s = await tx.source.create({ data: { kind: "OTHER", title: ns.title, url: ns.url, notes: "Added with a closing rank.", createdById } });
  return s.id;
}

export async function listCollegeClosingRanks(collegeId: string, q: { year?: number; quota?: Quota; round?: Round } = {}) {
  await indiaCollege(collegeId);
  const rows = await prisma.closingRank.findMany({
    where: { collegeId, ...(q.year ? { year: q.year } : {}), ...(q.quota ? { quota: q.quota } : {}), ...(q.round ? { round: q.round } : {}) },
    include: rankInclude,
  });
  const years = await prisma.closingRank.findMany({ where: { collegeId }, distinct: ["year"], select: { year: true }, orderBy: { year: "desc" } });
  return { items: sortRows(rows).map(rankDto), years: years.map((y) => y.year) };
}

export async function createClosingRank(actor: AuditActor, collegeId: string, input: ClosingRankInput) {
  await indiaCollege(collegeId);
  const n = await normalise(collegeId, input);
  try {
    const row = await prisma.$transaction(async (tx) => {
      const sourceId = await resolveSource(tx, n, actor.id);
      const r = await tx.closingRank.create({ data: { ...n.data, sourceId, collegeId, createdById: actor.id }, include: rankInclude });
      await audit(tx, { actor, action: "closing-rank.create", entityType: "ClosingRank", entityId: r.id, after: { collegeId, ...n.data, sourceId } });
      return r;
    });
    return { closingRank: rankDto(row), warnings: n.warnings };
  } catch (e) {
    if (P2002(e)) throw AppError.conflict("This college already has a closing rank for the same year, counselling body, quota (and quota label), category, PwD and round. Edit that row instead.");
    throw e;
  }
}

export async function updateClosingRank(actor: AuditActor, id: string, patch: Partial<ClosingRankInput>) {
  const cur = await prisma.closingRank.findUnique({ where: { id } });
  if (!cur) throw AppError.notFound("Closing rank not found.");
  const merged: ClosingRankInput = {
    counsellingBodyId: patch.counsellingBodyId ?? cur.counsellingBodyId,
    year: patch.year ?? cur.year,
    quota: patch.quota ?? cur.quota,
    quotaLabel: patch.quotaLabel !== undefined ? patch.quotaLabel : cur.quotaLabel,
    // A new label without an explicit category is re-parsed; otherwise the stored category stays.
    category: patch.category !== undefined ? patch.category : patch.categoryLabel !== undefined ? undefined : cur.category,
    categoryLabel: patch.categoryLabel ?? cur.categoryLabel,
    isPwd: patch.isPwd ?? (patch.categoryLabel !== undefined ? undefined : cur.isPwd),
    round: patch.round ?? cur.round,
    closingRank: patch.closingRank ?? cur.closingRank,
    closingScore: patch.closingScore !== undefined ? patch.closingScore : cur.closingScore,
    stateRank: patch.stateRank !== undefined ? patch.stateRank : cur.stateRank,
    seats: patch.seats !== undefined ? patch.seats : cur.seats,
    sourceId: patch.sourceId !== undefined || patch.source ? (patch.sourceId ?? null) : cur.sourceId,
    source: patch.source ?? null,
    checkedAt: patch.checkedAt ?? cur.checkedAt.toISOString(),
  };
  const n = await normalise(cur.collegeId, merged, id);
  try {
    const row = await prisma.$transaction(async (tx) => {
      const sourceId = await resolveSource(tx, n, actor.id);
      const r = await tx.closingRank.update({ where: { id }, data: { ...n.data, sourceId }, include: rankInclude });
      await audit(tx, { actor, action: "closing-rank.update", entityType: "ClosingRank", entityId: id, before: cur, after: { ...n.data, sourceId } });
      return r;
    });
    return { closingRank: rankDto(row), warnings: n.warnings };
  } catch (e) {
    if (P2002(e)) throw AppError.conflict("Another row already has this year, counselling body, quota, category, PwD and round.");
    throw e;
  }
}

export async function deleteClosingRank(actor: AuditActor, id: string) {
  const cur = await prisma.closingRank.findUnique({ where: { id } });
  if (!cur) throw AppError.notFound("Closing rank not found.");
  await prisma.$transaction(async (tx) => {
    await tx.closingRank.delete({ where: { id } });
    await audit(tx, { actor, action: "closing-rank.delete", entityType: "ClosingRank", entityId: id, before: cur });
  });
}

// ---- public ----------------------------------------------------------------------------------------

export const CLOSING_RANK_DEFINITION = "The closing rank is the last All-India Rank that got a seat in that round. Lower is harder.";

export async function getPublicClosingRanks(slug: string, q: { year?: number; quota?: Quota; category?: Category; round?: Round; pwd?: boolean } = {}) {
  const college = await prisma.college.findFirst({ where: { AND: [pageWhere, { slug: slug.toLowerCase(), kind: "INDIA" }] }, select: { id: true, slug: true, name: true } });
  if (!college) throw AppError.notFound("We could not find that college.");
  const [rows, years, config] = await Promise.all([
    prisma.closingRank.findMany({
      where: {
        collegeId: college.id,
        ...(q.year ? { year: q.year } : {}), ...(q.quota ? { quota: q.quota } : {}), ...(q.category ? { category: q.category } : {}),
        ...(q.round ? { round: q.round } : {}), ...(q.pwd !== undefined ? { isPwd: q.pwd } : {}),
      },
      include: { counsellingBody: { select: { code: true, name: true } }, source: { select: { title: true, url: true } } },
    }),
    prisma.closingRank.findMany({ where: { collegeId: college.id }, distinct: ["year"], select: { year: true }, orderBy: { year: "desc" } }),
    getPublicSiteConfig(),
  ]);
  const d = config.disclaimers["NOT_GUARANTEED"]!;
  return {
    college: { slug: college.slug, name: college.name },
    years: years.map((y) => y.year),
    rows: sortRows(rows).map((r) => ({
      year: r.year, counsellingBody: r.counsellingBody, quota: r.quota, quotaLabel: r.quotaLabel, category: r.category, categoryLabel: r.categoryLabel,
      isPwd: r.isPwd, round: r.round, closingRank: r.closingRank, closingScore: r.closingScore, stateRank: r.stateRank, seats: r.seats,
      source: r.source, checkedAt: iso(r.checkedAt),
    })),
    lastCheckedAt: rows.length ? iso(new Date(Math.min(...rows.map((r) => r.checkedAt.getTime())))) : null,
    definition: CLOSING_RANK_DEFINITION,
    meta: { disclaimer: { key: "NOT_GUARANTEED", version: d.version, text: d.text } },
  };
}
