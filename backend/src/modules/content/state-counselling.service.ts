import type { Prisma } from "../../generated/prisma/client";
import { audit, type AuditActor } from "../../lib/audit";
import { AppError, type FieldError } from "../../lib/errors";
import { cleanMd, markdownProblems } from "../../lib/markdown";
import { prisma } from "../../lib/prisma";
import { fail } from "../college/college.service";
import { publicWhere } from "../college/college.public.service";
import { getPublicSiteConfig } from "../site/site.service";
import { checkSourceList, missingToFields, pastDateOrNull, type MissingItem } from "./content.shared";
import { listFaqsFor, listPublicFaqs } from "./faq.service";

// State counselling pages (Phase 7b, history.md D-224 onwards). One page per state. The authority running the counselling is a
// STATE counselling body of that same state (Phase 5b). Step dates stay empty until the official notice gives them (never guessed).

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const MAX_STEPS = 15;

export interface StepInput { title: string; description?: string | null; date?: string | null; dateNote?: string | null }
export interface StateCounsellingInput {
  counsellingBodyId?: string | null;
  seatsRule?: string | null;
  whoCanApply?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  lastCheckedAt?: string | null;
  steps?: StepInput[];
  sources?: Array<{ sourceId: string; checkedAt: string }>;
}

const include = {
  counsellingBody: { select: { id: true, code: true, name: true, website: true } },
  steps: { orderBy: [{ sort: "asc" }, { id: "asc" }] },
  sources: { orderBy: [{ sort: "asc" }, { id: "asc" }], include: { source: { select: { id: true, title: true, publisher: true, url: true } } } },
} satisfies Prisma.StateCounsellingInclude;
type Row = Prisma.StateCounsellingGetPayload<{ include: typeof include }>;

export function missingFor(r: Row | null): MissingItem[] {
  const m: MissingItem[] = [];
  if (!r?.counsellingBodyId) m.push({ field: "counsellingBodyId", message: "Pick the authority that runs this state's counselling." });
  if (!r?.seatsRule) m.push({ field: "seatsRule", message: "Explain which seats this counselling fills." });
  if (!r?.whoCanApply) m.push({ field: "whoCanApply", message: "Explain who can apply." });
  if (!r?.steps.length) m.push({ field: "steps", message: "Add at least one counselling step." });
  if (!r?.sources.length) m.push({ field: "sources", message: "Add at least one official source." });
  if (!r?.lastCheckedAt) m.push({ field: "lastCheckedAt", message: "Set the date the page was last checked." });
  return m;
}

function dto(r: Row | null) {
  return {
    status: r?.status ?? "DRAFT",
    publishedAt: iso(r?.publishedAt),
    counsellingBody: r?.counsellingBody ?? null,
    seatsRule: r?.seatsRule ?? null,
    whoCanApply: r?.whoCanApply ?? null,
    seoTitle: r?.seoTitle ?? null,
    seoDescription: r?.seoDescription ?? null,
    lastCheckedAt: iso(r?.lastCheckedAt),
    updatedAt: iso(r?.updatedAt),
    steps: (r?.steps ?? []).map((s) => ({ sort: s.sort, title: s.title, description: s.description, date: day(s.date), dateNote: s.dateNote })),
    sources: (r?.sources ?? []).map((s) => ({ sourceId: s.source.id, title: s.source.title, publisher: s.source.publisher, url: s.source.url, checkedAt: s.checkedAt.toISOString() })),
  };
}

async function stateOr404(id: string) {
  const s = await prisma.state.findUnique({ where: { id }, select: { id: true, slug: true, name: true, code: true, isLive: true } });
  if (!s) throw AppError.notFound("State not found.");
  return s;
}

export async function getStateCounsellingAdmin(stateId: string) {
  const state = await stateOr404(stateId);
  const r = await prisma.stateCounselling.findUnique({ where: { stateId }, include });
  return { state, counselling: dto(r), missing: missingFor(r), faqs: await listFaqsFor("STATE", stateId) };
}

function parseDay(path: string, v: string, errors: FieldError[]): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())) {
    errors.push({ path, message: "Enter a date as YYYY-MM-DD." });
    return null;
  }
  return new Date(`${v}T00:00:00Z`);
}

export async function saveStateCounselling(actor: AuditActor, stateId: string, input: StateCounsellingInput) {
  await stateOr404(stateId);
  const errors: FieldError[] = [
    ...markdownProblems("seatsRule", input.seatsRule, 2000),
    ...markdownProblems("whoCanApply", input.whoCanApply, 2000),
    ...markdownProblems("seoTitle", input.seoTitle, 70),
    ...markdownProblems("seoDescription", input.seoDescription, 170),
  ];
  if (input.counsellingBodyId) {
    const body = await prisma.counsellingBody.findUnique({ where: { id: input.counsellingBodyId }, select: { level: true, stateId: true, name: true } });
    if (!body) errors.push({ path: "counsellingBodyId", message: "There is no counselling body with this id." });
    else if (body.level !== "STATE" || body.stateId !== stateId) errors.push({ path: "counsellingBodyId", message: `${body.name} is not this state's counselling body. Pick (or add) the body that runs this state's counselling.` });
  }
  const steps: Array<{ title: string; description: string | null; date: Date | null; dateNote: string | null }> = [];
  if (input.steps) {
    if (input.steps.length > MAX_STEPS) errors.push({ path: "steps", message: `Keep it to ${MAX_STEPS} steps or fewer.` });
    input.steps.forEach((s, i) => {
      if (!s.title.trim()) errors.push({ path: `steps[${i}].title`, message: "Name the step." });
      errors.push(...markdownProblems(`steps[${i}].title`, s.title, 120), ...markdownProblems(`steps[${i}].description`, s.description, 1000), ...markdownProblems(`steps[${i}].dateNote`, s.dateNote, 160));
      steps.push({ title: s.title.trim(), description: cleanMd(s.description), date: s.date ? parseDay(`steps[${i}].date`, s.date, errors) : null, dateNote: cleanMd(s.dateNote) });
    });
  }
  const sources = input.sources ? await checkSourceList(input.sources, errors) : undefined;
  const lastCheckedAt = pastDateOrNull("lastCheckedAt", input.lastCheckedAt, errors);
  if (errors.length) fail(errors);

  const data: Prisma.StateCounsellingUncheckedUpdateInput = {};
  if (input.counsellingBodyId !== undefined) data.counsellingBodyId = input.counsellingBodyId;
  for (const k of ["seatsRule", "whoCanApply", "seoTitle", "seoDescription"] as const) if (input[k] !== undefined) data[k] = cleanMd(input[k]);
  if (lastCheckedAt !== undefined) data.lastCheckedAt = lastCheckedAt;

  const before = await prisma.stateCounselling.findUnique({ where: { stateId }, include });
  await prisma.$transaction(async (tx) => {
    await tx.stateCounselling.upsert({
      where: { stateId },
      create: { ...(data as Prisma.StateCounsellingUncheckedCreateInput), stateId, updatedById: actor.id },
      update: { ...data, updatedById: actor.id },
    });
    if (input.steps) {
      await tx.counsellingStep.deleteMany({ where: { stateId } });
      if (steps.length) await tx.counsellingStep.createMany({ data: steps.map((s, i) => ({ ...s, stateId, sort: i })) });
    }
    if (sources) {
      await tx.stateCounsellingSource.deleteMany({ where: { stateId } });
      if (sources.length) await tx.stateCounsellingSource.createMany({ data: sources.map((s, i) => ({ stateId, sourceId: s.sourceId, checkedAt: s.checkedAt, sort: i })) });
    }
    const after = await tx.stateCounselling.findUniqueOrThrow({ where: { stateId }, include });
    if (after.status === "PUBLISHED") {
      const missing = missingFor(after);
      if (missing.length) throw AppError.invalid("This page is published, so it cannot be left incomplete. Fill these in, or unpublish it first.", missingToFields(missing));
    }
    await audit(tx, { actor, action: "state-counselling.save", entityType: "State", entityId: stateId, before: before ? dto(before) : null, after: dto(after) });
  });
  return getStateCounsellingAdmin(stateId);
}

export async function publishStateCounselling(actor: AuditActor, stateId: string) {
  await stateOr404(stateId);
  const r = await prisma.stateCounselling.findUnique({ where: { stateId }, include });
  const missing = missingFor(r);
  if (missing.length) throw AppError.invalid(`This page cannot be published yet: ${missing.length} ${missing.length === 1 ? "thing is" : "things are"} missing.`, missingToFields(missing));
  if (r!.status !== "PUBLISHED") {
    await prisma.$transaction(async (tx) => {
      await tx.stateCounselling.update({ where: { stateId }, data: { status: "PUBLISHED", publishedAt: new Date(), updatedById: actor.id } });
      await audit(tx, { actor, action: "state-counselling.publish", entityType: "State", entityId: stateId });
    });
  }
  return getStateCounsellingAdmin(stateId);
}

export async function unpublishStateCounselling(actor: AuditActor, stateId: string) {
  await stateOr404(stateId);
  const r = await prisma.stateCounselling.findUnique({ where: { stateId } });
  if (r?.status === "PUBLISHED") {
    await prisma.$transaction(async (tx) => {
      await tx.stateCounselling.update({ where: { stateId }, data: { status: "DRAFT", updatedById: actor.id } });
      await audit(tx, { actor, action: "state-counselling.unpublish", entityType: "State", entityId: stateId });
    });
  }
  return getStateCounsellingAdmin(stateId);
}

// ---- public ----------------------------------------------------------------------------------------

const publishedWhere = { isLive: true, counselling: { is: { status: "PUBLISHED" as const } } };

export async function liveIndiaCounts() {
  const rows = await prisma.college.groupBy({ by: ["stateId"], where: { AND: [publicWhere, { kind: "INDIA" }] }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.stateId, r._count._all]));
}

export async function listPublicStates() {
  const [states, counts] = await Promise.all([
    prisma.state.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { counselling: { select: { status: true, counsellingBody: { select: { code: true, name: true } } } } } }),
    liveIndiaCounts(),
  ]);
  const items = states.map((s) => {
    const hasPage = s.isLive && s.counselling?.status === "PUBLISHED";
    return {
      slug: s.slug, name: s.name, code: s.code, isLive: s.isLive, hasPage,
      counsellingBody: hasPage ? (s.counselling!.counsellingBody ?? null) : null,
      liveCollegeCount: counts.get(s.id) ?? 0,
    };
  });
  return { items: [...items.filter((i) => i.hasPage), ...items.filter((i) => !i.hasPage)] };
}

export async function getPublicStateCounselling(slug: string) {
  const s = await prisma.state.findFirst({ where: { slug: slug.toLowerCase(), ...publishedWhere }, include: { counselling: { include } } });
  if (!s || !s.counselling) throw AppError.notFound("We could not find that counselling page.");
  const [counts, faqs, years, config] = await Promise.all([
    liveIndiaCounts(),
    listPublicFaqs("STATE", s.id),
    prisma.closingRank.findMany({ where: { college: { is: { AND: [publicWhere, { stateId: s.id }] } } }, distinct: ["year"], select: { year: true }, orderBy: { year: "desc" } }),
    getPublicSiteConfig(),
  ]);
  const c = dto(s.counselling);
  const d = config.disclaimers["NOT_GUARANTEED"]!;
  return {
    state: { slug: s.slug, name: s.name, code: s.code },
    counselling: {
      counsellingBody: c.counsellingBody ? { code: c.counsellingBody.code, name: c.counsellingBody.name, website: c.counsellingBody.website } : null,
      seatsRule: c.seatsRule, whoCanApply: c.whoCanApply, seoTitle: c.seoTitle, seoDescription: c.seoDescription,
      lastCheckedAt: c.lastCheckedAt, publishedAt: c.publishedAt, updatedAt: c.updatedAt,
    },
    steps: c.steps,
    sources: c.sources.map(({ sourceId: _id, ...x }) => x),
    faqs,
    liveCollegeCount: counts.get(s.id) ?? 0,
    closingRankYears: years.map((y) => y.year),
    meta: { disclaimer: { key: "NOT_GUARANTEED", version: d.version, text: d.text } },
  };
}
