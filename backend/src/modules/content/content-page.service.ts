import type { Prisma } from "../../generated/prisma/client";
import { audit, type AuditActor } from "../../lib/audit";
import { AppError, type FieldError } from "../../lib/errors";
import { cleanMd, markdownProblems } from "../../lib/markdown";
import { prisma } from "../../lib/prisma";
import { fail } from "../college/college.service";
import { checkSourceList, missingToFields, pastDateOrNull, type MissingItem } from "./content.shared";
import { listFaqsFor, listPublicFaqs } from "./faq.service";

// Guides and site pages (Phase 7c, history.md D-228 onwards). Guides hold facts students act on, so publishing one needs a summary,
// at least one source and a last-checked date; About, Contact, legal and "how we check" pages need only their text.

export type PageKind = "ABOUT" | "CONTACT" | "LEGAL" | "HOW_WE_CHECK" | "GUIDE";
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface PageInput {
  slug?: string;
  title?: string;
  summary?: string | null;
  body?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  authorName?: string | null;
  reviewedBy?: string | null;
  lastCheckedAt?: string | null;
  sort?: number;
  sources?: Array<{ sourceId: string; checkedAt: string }>;
}

const include = {
  sources: { orderBy: [{ sort: "asc" }, { id: "asc" }], include: { source: { select: { id: true, title: true, publisher: true, url: true } } } },
} satisfies Prisma.ContentPageInclude;
type Row = Prisma.ContentPageGetPayload<{ include: typeof include }>;

export function missingFor(p: Row): MissingItem[] {
  const m: MissingItem[] = [];
  if (!p.body) m.push({ field: "body", message: "Write the page." });
  if (p.kind === "GUIDE") {
    if (!p.summary) m.push({ field: "summary", message: "Write the one-line summary shown on guide cards." });
    if (!p.sources.length) m.push({ field: "sources", message: "A guide needs at least one official source." });
    if (!p.lastCheckedAt) m.push({ field: "lastCheckedAt", message: "Set the date the guide was last checked." });
  }
  return m;
}

const summaryDto = (p: Row | Prisma.ContentPageGetPayload<object>) => ({
  id: p.id, slug: p.slug, kind: p.kind, status: p.status, title: p.title, summary: p.summary, sort: p.sort,
  lastCheckedAt: iso(p.lastCheckedAt), publishedAt: iso(p.publishedAt), updatedAt: p.updatedAt.toISOString(),
});

function dto(p: Row) {
  return {
    ...summaryDto(p),
    body: p.body, seoTitle: p.seoTitle, seoDescription: p.seoDescription, authorName: p.authorName, reviewedBy: p.reviewedBy,
    slugLocked: p.firstPublishedAt !== null,
    sources: p.sources.map((s) => ({ sourceId: s.source.id, title: s.source.title, publisher: s.source.publisher, url: s.source.url, checkedAt: s.checkedAt.toISOString() })),
  };
}

async function pageOr404(id: string) {
  const p = await prisma.contentPage.findUnique({ where: { id }, include });
  if (!p) throw AppError.notFound("Page not found.");
  return p;
}

export async function getPageAdmin(id: string) {
  const p = await pageOr404(id);
  return { page: dto(p), missing: missingFor(p), faqs: p.kind === "GUIDE" ? await listFaqsFor("GUIDE", p.id) : [] };
}

export async function listPagesAdmin(q: { kind?: PageKind; status?: "DRAFT" | "PUBLISHED" }) {
  const rows = await prisma.contentPage.findMany({
    where: { ...(q.kind ? { kind: q.kind } : {}), ...(q.status ? { status: q.status } : {}) },
    orderBy: [{ kind: "asc" }, { sort: "asc" }, { title: "asc" }],
  });
  return { items: rows.map(summaryDto) };
}

async function validate(input: PageInput, current?: Row) {
  const errors: FieldError[] = [
    ...markdownProblems("title", input.title, 160),
    ...markdownProblems("summary", input.summary, 300),
    ...markdownProblems("body", input.body, 60_000),
    ...markdownProblems("seoTitle", input.seoTitle, 70),
    ...markdownProblems("seoDescription", input.seoDescription, 170),
    ...markdownProblems("authorName", input.authorName, 120),
    ...markdownProblems("reviewedBy", input.reviewedBy, 120),
  ];
  if (input.title !== undefined && !input.title.trim()) errors.push({ path: "title", message: "The title cannot be empty." });
  let slug: string | undefined;
  if (input.slug !== undefined) {
    slug = input.slug.trim().toLowerCase();
    if (!SLUG.test(slug) || slug.length > 120) errors.push({ path: "slug", message: "Use lower-case letters, digits and single hyphens, e.g. aiq-or-state-quota." });
    else if (current && current.firstPublishedAt && slug !== current.slug) errors.push({ path: "slug", message: "This page has been published, so its web address is fixed (links to it would break)." });
    else if (slug !== current?.slug && (await prisma.contentPage.findUnique({ where: { slug }, select: { id: true } }))) errors.push({ path: "slug", message: `Another page already uses "${slug}".` });
  }
  const sources = input.sources ? await checkSourceList(input.sources, errors) : undefined;
  const lastCheckedAt = pastDateOrNull("lastCheckedAt", input.lastCheckedAt, errors);
  if (errors.length) fail(errors);

  const data: Prisma.ContentPageUncheckedUpdateInput = {};
  if (slug !== undefined) data.slug = slug;
  if (input.title !== undefined) data.title = input.title.trim();
  for (const k of ["summary", "body", "seoTitle", "seoDescription", "authorName", "reviewedBy"] as const) if (input[k] !== undefined) data[k] = cleanMd(input[k]);
  if (lastCheckedAt !== undefined) data.lastCheckedAt = lastCheckedAt;
  if (input.sort !== undefined) data.sort = input.sort;
  return { data, sources };
}

async function writeSources(tx: Prisma.TransactionClient, pageId: string, sources: Array<{ sourceId: string; checkedAt: Date }>) {
  await tx.contentPageSource.deleteMany({ where: { pageId } });
  if (sources.length) await tx.contentPageSource.createMany({ data: sources.map((s, i) => ({ pageId, sourceId: s.sourceId, checkedAt: s.checkedAt, sort: i })) });
}

export async function createPage(actor: AuditActor, input: PageInput & { kind: PageKind; slug: string; title: string }) {
  const { data, sources } = await validate(input);
  const id = await prisma.$transaction(async (tx) => {
    const p = await tx.contentPage.create({ data: { ...(data as Prisma.ContentPageUncheckedCreateInput), kind: input.kind, updatedById: actor.id } });
    if (sources) await writeSources(tx, p.id, sources);
    await audit(tx, { actor, action: "content-page.create", entityType: "ContentPage", entityId: p.id, after: { kind: input.kind, slug: p.slug, title: p.title } });
    return p.id;
  });
  return getPageAdmin(id);
}

export async function updatePage(actor: AuditActor, id: string, input: PageInput) {
  const current = await pageOr404(id);
  const { data, sources } = await validate(input, current);
  await prisma.$transaction(async (tx) => {
    await tx.contentPage.update({ where: { id }, data: { ...data, updatedById: actor.id } });
    if (sources) await writeSources(tx, id, sources);
    const after = await tx.contentPage.findUniqueOrThrow({ where: { id }, include });
    if (after.status === "PUBLISHED") {
      const missing = missingFor(after);
      if (missing.length) throw AppError.invalid("This page is published, so it cannot be left incomplete. Fill these in, or unpublish it first.", missingToFields(missing));
    }
    await audit(tx, { actor, action: "content-page.update", entityType: "ContentPage", entityId: id, before: dto(current), after: dto(after) });
  });
  return getPageAdmin(id);
}

export async function publishPage(actor: AuditActor, id: string) {
  const p = await pageOr404(id);
  const missing = missingFor(p);
  if (missing.length) throw AppError.invalid(`This page cannot be published yet: ${missing.length} ${missing.length === 1 ? "thing is" : "things are"} missing.`, missingToFields(missing));
  if (p.status !== "PUBLISHED") {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.contentPage.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: now, firstPublishedAt: p.firstPublishedAt ?? now, updatedById: actor.id } });
      await audit(tx, { actor, action: "content-page.publish", entityType: "ContentPage", entityId: id, after: { slug: p.slug } });
    });
  }
  return getPageAdmin(id);
}

export async function unpublishPage(actor: AuditActor, id: string) {
  const p = await pageOr404(id);
  if (p.status === "PUBLISHED") {
    await prisma.$transaction(async (tx) => {
      await tx.contentPage.update({ where: { id }, data: { status: "DRAFT", updatedById: actor.id } });
      await audit(tx, { actor, action: "content-page.unpublish", entityType: "ContentPage", entityId: id });
    });
  }
  return getPageAdmin(id);
}

/** Only a page that was never published can be deleted; a published one is unpublished instead, so its address is never reused by accident. */
export async function deletePage(actor: AuditActor, id: string) {
  const p = await pageOr404(id);
  if (p.firstPublishedAt) throw AppError.conflict("This page has been published before, so it is kept. Unpublish it instead.");
  await prisma.$transaction(async (tx) => {
    await tx.faq.deleteMany({ where: { scope: "GUIDE", refId: id } });
    await tx.contentPage.delete({ where: { id } });
    await audit(tx, { actor, action: "content-page.delete", entityType: "ContentPage", entityId: id, before: { kind: p.kind, slug: p.slug, title: p.title } });
  });
}

// ---- public ----------------------------------------------------------------------------------------

function publicPage(p: Row) {
  return {
    slug: p.slug, kind: p.kind, title: p.title, summary: p.summary, body: p.body ?? "", seoTitle: p.seoTitle, seoDescription: p.seoDescription,
    authorName: p.authorName, reviewedBy: p.reviewedBy, lastCheckedAt: iso(p.lastCheckedAt), publishedAt: iso(p.publishedAt), updatedAt: p.updatedAt.toISOString(),
    sources: p.sources.map((s) => ({ title: s.source.title, publisher: s.source.publisher, url: s.source.url, checkedAt: s.checkedAt.toISOString() })),
  };
}

export async function getPublicPage(slug: string) {
  const p = await prisma.contentPage.findFirst({ where: { slug: slug.toLowerCase(), status: "PUBLISHED", kind: { not: "GUIDE" } }, include });
  if (!p) throw AppError.notFound("We could not find that page.");
  return { page: publicPage(p) };
}

export async function listPublicGuides() {
  const rows = await prisma.contentPage.findMany({ where: { kind: "GUIDE", status: "PUBLISHED" }, orderBy: [{ sort: "asc" }, { publishedAt: "desc" }, { id: "asc" }] });
  return { items: rows.map((p) => ({ slug: p.slug, title: p.title, summary: p.summary ?? "", lastCheckedAt: iso(p.lastCheckedAt), publishedAt: iso(p.publishedAt), updatedAt: p.updatedAt.toISOString() })) };
}

export async function getPublicGuide(slug: string) {
  const p = await prisma.contentPage.findFirst({ where: { slug: slug.toLowerCase(), status: "PUBLISHED", kind: "GUIDE" }, include });
  if (!p) throw AppError.notFound("We could not find that guide.");
  return { guide: publicPage(p), faqs: await listPublicFaqs("GUIDE", p.id) };
}
