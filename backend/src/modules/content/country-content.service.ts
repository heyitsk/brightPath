import type { Prisma } from "../../generated/prisma/client";
import { audit, type AuditActor } from "../../lib/audit";
import { AppError, type FieldError } from "../../lib/errors";
import { cleanMd, markdownProblems } from "../../lib/markdown";
import { prisma } from "../../lib/prisma";
import { fail } from "../college/college.service";
import { publicWhere } from "../college/college.public.service";
import { parsePastDate } from "../reference/reference.schemas";
import { getPublicSiteConfig } from "../site/site.service";
import { listPublicFaqs, listFaqsFor } from "./faq.service";

// Country pages (Phase 7a, history.md D-218 onwards). Staff write the content; the page is public only when the content is
// PUBLISHED and the country is LIVE. Publishing needs the minimum a student must see with a source (D-220).

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export interface CostRow { label: string; perYearInr: { min: number; max: number }; wholeCourseInr: { min: number; max: number } }
export interface RecognitionRule { strong: string; rest: string }

export interface CountryContentInput {
  intro?: string | null;
  whyStudy?: string[];
  recognitionExplainer?: string | null;
  recognitionRules?: RecognitionRule[];
  admissionSteps?: string[];
  cautions?: string[];
  costRows?: CostRow[];
  costNote?: string | null;
  typicalFeeMinInr?: number | null;
  typicalFeeMaxInr?: number | null;
  courseLengthMonths?: number | null;
  teachingLanguage?: string | null;
  intakeMonths?: number[];
  winterLow?: string | null;
  currency?: string | null;
  heroImageUrl?: string | null;
  heroImageHint?: string | null;
  writtenBy?: string | null;
  reviewedBy?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  lastCheckedAt?: string | null;
  sources?: Array<{ sourceId: string; checkedAt: string }>;
}

const include = {
  sources: { orderBy: [{ sort: "asc" }, { id: "asc" }], include: { source: { select: { id: true, title: true, publisher: true, url: true } } } },
} satisfies Prisma.CountryContentInclude;
type Row = Prisma.CountryContentGetPayload<{ include: typeof include }>;

export type MissingItem = { field: string; message: string };

/** What publishing still needs. Empty = ready. */
export function missingFor(c: { intro: string | null; whyStudy: string[]; recognitionExplainer: string | null; lastCheckedAt: Date | null; sourceCount: number }): MissingItem[] {
  const m: MissingItem[] = [];
  if (!c.intro) m.push({ field: "intro", message: "Write the introduction." });
  if (!c.whyStudy.length) m.push({ field: "whyStudy", message: "Add at least one reason students choose this country." });
  if (!c.recognitionExplainer) m.push({ field: "recognitionExplainer", message: "Explain recognition (NMC 2021 rules, WDOMS) for this country." });
  if (c.sourceCount === 0) m.push({ field: "sources", message: "Add at least one official source." });
  if (!c.lastCheckedAt) m.push({ field: "lastCheckedAt", message: "Set the date the page was last checked." });
  return m;
}

const missingOf = (r: Row | null) =>
  missingFor({ intro: r?.intro ?? null, whyStudy: r?.whyStudy ?? [], recognitionExplainer: r?.recognitionExplainer ?? null, lastCheckedAt: r?.lastCheckedAt ?? null, sourceCount: r?.sources.length ?? 0 });

function contentDto(r: Row | null) {
  return {
    status: r?.status ?? "DRAFT",
    publishedAt: iso(r?.publishedAt),
    intro: r?.intro ?? null,
    whyStudy: r?.whyStudy ?? [],
    recognitionExplainer: r?.recognitionExplainer ?? null,
    recognitionRules: (r?.recognitionRules as unknown as RecognitionRule[] | undefined) ?? [],
    admissionSteps: r?.admissionSteps ?? [],
    cautions: r?.cautions ?? [],
    costRows: (r?.costRows as unknown as CostRow[] | undefined) ?? [],
    costNote: r?.costNote ?? null,
    typicalFeeRange: r?.typicalFeeMinInr != null && r?.typicalFeeMaxInr != null ? { minInr: r.typicalFeeMinInr, maxInr: r.typicalFeeMaxInr } : null,
    courseLengthMonths: r?.courseLengthMonths ?? null,
    teachingLanguage: r?.teachingLanguage ?? null,
    intakeMonths: r?.intakeMonths ?? [],
    winterLow: r?.winterLow ?? null,
    currency: r?.currency ?? null,
    heroImageUrl: r?.heroImageUrl ?? null,
    heroImageHint: r?.heroImageHint ?? null,
    writtenBy: r?.writtenBy ?? null,
    reviewedBy: r?.reviewedBy ?? null,
    seoTitle: r?.seoTitle ?? null,
    seoDescription: r?.seoDescription ?? null,
    lastCheckedAt: iso(r?.lastCheckedAt),
    updatedAt: iso(r?.updatedAt),
    sources: (r?.sources ?? []).map((s) => ({ sourceId: s.source.id, title: s.source.title, publisher: s.source.publisher, url: s.source.url, checkedAt: s.checkedAt.toISOString() })),
  };
}

async function countryOr404(id: string) {
  const c = await prisma.country.findUnique({ where: { id }, select: { id: true, slug: true, name: true, status: true } });
  if (!c) throw AppError.notFound("Country not found.");
  return c;
}

export async function getCountryContentAdmin(countryId: string) {
  const country = await countryOr404(countryId);
  const r = await prisma.countryContent.findUnique({ where: { countryId }, include });
  return { country, content: contentDto(r), missing: missingOf(r), faqs: await listFaqsFor("COUNTRY", countryId) };
}

// ---- validation ------------------------------------------------------------------------------------

const ITEM_MAX = 300;
const SHORT_MAX = 200;

function listProblems(path: string, items: string[] | undefined, maxItems: number): FieldError[] {
  if (!items) return [];
  const out: FieldError[] = [];
  if (items.length > maxItems) out.push({ path, message: `Keep it to ${maxItems} items or fewer.` });
  items.forEach((s, i) => {
    if (!s.trim()) out.push({ path: `${path}[${i}]`, message: "Remove empty lines." });
    out.push(...markdownProblems(`${path}[${i}]`, s, ITEM_MAX));
  });
  return out;
}

const range = (r: { min: number; max: number }) => Number.isInteger(r.min) && Number.isInteger(r.max) && r.min >= 0 && r.max >= r.min && r.max <= 2_000_000_000;

async function validate(input: CountryContentInput): Promise<{ data: Prisma.CountryContentUncheckedUpdateInput; sources?: Array<{ sourceId: string; checkedAt: Date }> }> {
  const errors: FieldError[] = [
    ...markdownProblems("intro", input.intro, 4000),
    ...markdownProblems("recognitionExplainer", input.recognitionExplainer, 4000),
    ...markdownProblems("costNote", input.costNote, 1000),
    ...listProblems("whyStudy", input.whyStudy, 12),
    ...listProblems("admissionSteps", input.admissionSteps, 15),
    ...listProblems("cautions", input.cautions, 12),
  ];
  for (const [k, max] of [["teachingLanguage", 120], ["winterLow", 120], ["heroImageHint", SHORT_MAX], ["writtenBy", 120], ["reviewedBy", 120], ["seoTitle", 70], ["seoDescription", 170]] as const) {
    errors.push(...markdownProblems(k, input[k], max));
  }
  (input.recognitionRules ?? []).forEach((r, i) => {
    if (!r.strong.trim()) errors.push({ path: `recognitionRules[${i}].strong`, message: "The bold part cannot be empty." });
    errors.push(...markdownProblems(`recognitionRules[${i}].strong`, r.strong, 120), ...markdownProblems(`recognitionRules[${i}].rest`, r.rest, ITEM_MAX));
  });
  if ((input.recognitionRules?.length ?? 0) > 6) errors.push({ path: "recognitionRules", message: "Keep it to 6 rules or fewer." });
  (input.costRows ?? []).forEach((r, i) => {
    if (!r.label.trim()) errors.push({ path: `costRows[${i}].label`, message: "Name the cost row." });
    errors.push(...markdownProblems(`costRows[${i}].label`, r.label, 80));
    if (!range(r.perYearInr)) errors.push({ path: `costRows[${i}].perYearInr`, message: "Enter whole rupees, with max at least min." });
    if (!range(r.wholeCourseInr)) errors.push({ path: `costRows[${i}].wholeCourseInr`, message: "Enter whole rupees, with max at least min." });
  });
  if ((input.costRows?.length ?? 0) > 10) errors.push({ path: "costRows", message: "Keep it to 10 rows or fewer." });
  const minFee = input.typicalFeeMinInr;
  const maxFee = input.typicalFeeMaxInr;
  if ((minFee == null) !== (maxFee == null) && minFee !== undefined && maxFee !== undefined) errors.push({ path: "typicalFeeMaxInr", message: "Give both ends of the fee range, or neither." });
  if (minFee != null && maxFee != null && maxFee < minFee) errors.push({ path: "typicalFeeMaxInr", message: "The top of the range must be at least the bottom." });
  if (input.intakeMonths?.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) errors.push({ path: "intakeMonths", message: "Use month numbers 1 to 12." });
  if (input.currency && !/^[A-Za-z]{3}$/.test(input.currency)) errors.push({ path: "currency", message: "Use a 3-letter currency code such as RUB or USD." });
  if (input.heroImageUrl && !/^https:\/\/\S+$/.test(input.heroImageUrl)) errors.push({ path: "heroImageUrl", message: "Use a full https:// address." });

  let lastCheckedAt: Date | null | undefined;
  if (input.lastCheckedAt !== undefined) {
    if (input.lastCheckedAt === null) lastCheckedAt = null;
    else try { lastCheckedAt = parsePastDate("lastCheckedAt", input.lastCheckedAt); } catch (e) { errors.push(...((e as AppError).fields ?? [])); }
  }
  let sources: Array<{ sourceId: string; checkedAt: Date }> | undefined;
  if (input.sources) {
    sources = [];
    const seen = new Set<string>();
    const found = new Set((await prisma.source.findMany({ where: { id: { in: input.sources.map((s) => s.sourceId) } }, select: { id: true } })).map((s) => s.id));
    input.sources.forEach((s, i) => {
      if (!found.has(s.sourceId)) errors.push({ path: `sources[${i}].sourceId`, message: "There is no source with this id." });
      if (seen.has(s.sourceId)) errors.push({ path: `sources[${i}].sourceId`, message: "This source is listed twice." });
      seen.add(s.sourceId);
      try { sources!.push({ sourceId: s.sourceId, checkedAt: parsePastDate(`sources[${i}].checkedAt`, s.checkedAt) }); } catch (e) { errors.push(...((e as AppError).fields ?? [])); }
    });
  }
  if (errors.length) fail(errors);

  const data: Prisma.CountryContentUncheckedUpdateInput = {};
  const set = <K extends keyof Prisma.CountryContentUncheckedUpdateInput>(k: K, v: Prisma.CountryContentUncheckedUpdateInput[K] | undefined) => { if (v !== undefined) data[k] = v; };
  set("intro", input.intro === undefined ? undefined : cleanMd(input.intro));
  set("recognitionExplainer", input.recognitionExplainer === undefined ? undefined : cleanMd(input.recognitionExplainer));
  set("costNote", input.costNote === undefined ? undefined : cleanMd(input.costNote));
  set("whyStudy", input.whyStudy?.map((s) => s.trim()));
  set("admissionSteps", input.admissionSteps?.map((s) => s.trim()));
  set("cautions", input.cautions?.map((s) => s.trim()));
  set("recognitionRules", input.recognitionRules?.map((r) => ({ strong: r.strong.trim(), rest: r.rest.trim() })) as Prisma.InputJsonValue | undefined);
  set("costRows", input.costRows?.map((r) => ({ label: r.label.trim(), perYearInr: r.perYearInr, wholeCourseInr: r.wholeCourseInr })) as Prisma.InputJsonValue | undefined);
  set("typicalFeeMinInr", minFee);
  set("typicalFeeMaxInr", maxFee);
  set("courseLengthMonths", input.courseLengthMonths);
  set("intakeMonths", input.intakeMonths ? [...new Set(input.intakeMonths)].sort((a, b) => a - b) : undefined);
  set("currency", input.currency === undefined ? undefined : input.currency ? input.currency.toUpperCase() : null);
  for (const k of ["teachingLanguage", "winterLow", "heroImageUrl", "heroImageHint", "writtenBy", "reviewedBy", "seoTitle", "seoDescription"] as const) {
    set(k, input[k] === undefined ? undefined : cleanMd(input[k]));
  }
  set("lastCheckedAt", lastCheckedAt);
  return { data, sources };
}

/** Saves the content (draft, or onto a live page). A published page cannot be saved into an incomplete state. */
export async function saveCountryContent(actor: AuditActor, countryId: string, input: CountryContentInput) {
  await countryOr404(countryId);
  const { data, sources } = await validate(input);
  const before = await prisma.countryContent.findUnique({ where: { countryId }, include });
  await prisma.$transaction(async (tx) => {
    await tx.countryContent.upsert({
      where: { countryId },
      create: { ...(data as Prisma.CountryContentUncheckedCreateInput), countryId, updatedById: actor.id },
      update: { ...data, updatedById: actor.id },
    });
    if (sources) {
      await tx.countryContentSource.deleteMany({ where: { countryId } });
      if (sources.length) await tx.countryContentSource.createMany({ data: sources.map((s, i) => ({ countryId, sourceId: s.sourceId, checkedAt: s.checkedAt, sort: i })) });
    }
    const after = await tx.countryContent.findUniqueOrThrow({ where: { countryId }, include });
    if (after.status === "PUBLISHED") {
      const missing = missingOf(after);
      if (missing.length) throw AppError.invalid("This page is published, so it cannot be left incomplete. Fill these in, or unpublish it first.", missing.map((m) => ({ path: m.field, message: m.message })));
    }
    await audit(tx, { actor, action: "country-content.save", entityType: "Country", entityId: countryId, before: before ? contentDto(before) : null, after: contentDto(after) });
  });
  return getCountryContentAdmin(countryId);
}

export async function publishCountryContent(actor: AuditActor, countryId: string) {
  await countryOr404(countryId);
  const r = await prisma.countryContent.findUnique({ where: { countryId }, include });
  const missing = missingOf(r);
  if (missing.length) throw AppError.invalid(`This page cannot be published yet: ${missing.length} ${missing.length === 1 ? "thing is" : "things are"} missing.`, missing.map((m) => ({ path: m.field, message: m.message })));
  if (r!.status !== "PUBLISHED") {
    await prisma.$transaction(async (tx) => {
      await tx.countryContent.update({ where: { countryId }, data: { status: "PUBLISHED", publishedAt: new Date(), updatedById: actor.id } });
      await audit(tx, { actor, action: "country-content.publish", entityType: "Country", entityId: countryId });
    });
  }
  return getCountryContentAdmin(countryId);
}

export async function unpublishCountryContent(actor: AuditActor, countryId: string) {
  await countryOr404(countryId);
  const r = await prisma.countryContent.findUnique({ where: { countryId } });
  if (r?.status === "PUBLISHED") {
    await prisma.$transaction(async (tx) => {
      await tx.countryContent.update({ where: { countryId }, data: { status: "DRAFT", updatedById: actor.id } });
      await audit(tx, { actor, action: "country-content.unpublish", entityType: "Country", entityId: countryId });
    });
  }
  return getCountryContentAdmin(countryId);
}

// ---- public ----------------------------------------------------------------------------------------

/** Ready colleges per country, and which countries have an active NMC WARNING (on the country or one of its live colleges). */
async function countryStats() {
  const [counts, notices] = await Promise.all([
    prisma.college.groupBy({ by: ["countryId"], where: { AND: [publicWhere, { kind: "ABROAD" }] }, _count: { _all: true } }),
    prisma.nmcNotice.findMany({
      where: { isActive: true, severity: "WARNING", OR: [{ scope: "COUNTRY" }, { scope: "COLLEGE", college: { is: publicWhere } }] },
      select: { countryId: true, college: { select: { countryId: true } } },
    }),
  ]);
  const count = new Map(counts.map((c) => [c.countryId, c._count._all]));
  const alert = new Set(notices.map((n) => n.countryId ?? n.college?.countryId).filter((x): x is string => !!x));
  return { count, alert };
}

export async function listPublicCountries() {
  const [countries, stats] = await Promise.all([
    prisma.country.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { content: { select: { status: true } } } }),
    countryStats(),
  ]);
  const order = { LIVE: 0, COMING_SOON: 1 } as const;
  return {
    items: countries
      .sort((a, b) => order[a.status] - order[b.status])
      .map((c) => ({
        slug: c.slug, name: c.name, isoCode: c.isoCode, status: c.status, nearIndia: c.nearIndia, typicalFlightFromDelhi: c.typicalFlightFromDelhi,
        liveCollegeCount: c.status === "LIVE" ? (stats.count.get(c.id) ?? 0) : 0,
        hasPage: c.status === "LIVE" && c.content?.status === "PUBLISHED",
        nmcAlert: stats.alert.has(c.id),
      })),
  };
}

export async function getPublicCountry(slug: string) {
  const c = await prisma.country.findFirst({ where: { slug: slug.toLowerCase(), status: "LIVE", content: { is: { status: "PUBLISHED" } } }, include: { content: { include } } });
  if (!c || !c.content) throw AppError.notFound("We could not find that country page.");
  const [stats, notices, rate, faqs, config] = await Promise.all([
    countryStats(),
    prisma.nmcNotice.findMany({ where: { isActive: true, scope: "COUNTRY", countryId: c.id }, orderBy: { publishedAt: "desc" } }),
    c.content.currency ? prisma.fxRate.findUnique({ where: { currency: c.content.currency } }) : null,
    listPublicFaqs("COUNTRY", c.id),
    getPublicSiteConfig(),
  ]);
  const { status: _s, updatedAt: _u, sources, ...content } = contentDto(c.content);
  const d = config.disclaimers["FOREIGN_COLLEGES_NMC"]!;
  return {
    country: { slug: c.slug, name: c.name, isoCode: c.isoCode, nearIndia: c.nearIndia, typicalFlightFromDelhi: c.typicalFlightFromDelhi },
    content: { ...content, updatedAt: iso(c.content.updatedAt) },
    sources: sources.map(({ sourceId: _id, ...s }) => s),
    faqs,
    nmcNotices: notices.map((n) => ({ title: n.title, url: n.url, publishedAt: n.publishedAt.toISOString(), severity: n.severity, checkedAt: n.checkedAt.toISOString() })),
    nmcAlert: stats.alert.has(c.id),
    liveCollegeCount: stats.count.get(c.id) ?? 0,
    fx: rate ? { currency: rate.currency, rateToInr: Number(rate.rateToInr), asOf: rate.asOf.toISOString().slice(0, 10) } : null,
    meta: { disclaimer: { key: "FOREIGN_COLLEGES_NMC", version: d.version, text: d.text } },
  };
}
