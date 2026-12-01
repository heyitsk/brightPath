import { audit, type AuditActor } from "../../lib/audit";
import { AppError, type FieldError } from "../../lib/errors";
import { markdownProblems } from "../../lib/markdown";
import { prisma } from "../../lib/prisma";
import { fail } from "../college/college.service";

// Shared FAQ lists (Phase 7a, plan §4.7). One ordered list per page: a site-wide scope, or a country / state / guide page.
// College FAQs stay in college_faqs (Phase 4).

export type FaqScope = "GLOBAL" | "RANK_PREDICTOR" | "COLLEGE_FINDER" | "COUNTRY" | "STATE" | "GUIDE";
const NEEDS_REF: ReadonlySet<FaqScope> = new Set(["COUNTRY", "STATE", "GUIDE"]);
export const MAX_FAQS = 30;

export interface FaqItemInput { question: string; answer: string; isPublished?: boolean }

const dto = (f: { id: string; question: string; answer: string; sort: number; isPublished: boolean; updatedAt: Date }) => ({
  id: f.id, question: f.question, answer: f.answer, sort: f.sort, isPublished: f.isPublished, updatedAt: f.updatedAt.toISOString(),
});

/** Checks the scope / page pair: the page must exist (a GUIDE ref must be a guide page). */
async function checkRef(scope: FaqScope, refId: string | null | undefined): Promise<string | null> {
  if (!NEEDS_REF.has(scope)) {
    if (refId) fail([{ path: "refId", message: `${scope} FAQs are site-wide, so leave refId empty.` }]);
    return null;
  }
  if (!refId) fail([{ path: "refId", message: `${scope} FAQs belong to one page: give its refId.` }]);
  const exists =
    scope === "COUNTRY" ? await prisma.country.findUnique({ where: { id: refId! }, select: { id: true } })
    : scope === "STATE" ? await prisma.state.findUnique({ where: { id: refId! }, select: { id: true } })
    : await prisma.contentPage.findFirst({ where: { id: refId!, kind: "GUIDE" }, select: { id: true } });
  if (!exists) throw AppError.notFound(`There is no ${scope.toLowerCase()} with this id.`);
  return refId!;
}

export async function listFaqsFor(scope: FaqScope, refId: string | null) {
  const rows = await prisma.faq.findMany({ where: { scope, refId }, orderBy: [{ sort: "asc" }, { id: "asc" }] });
  return rows.map(dto);
}

export async function listFaqsAdmin(scope: FaqScope, refId?: string | null) {
  const ref = await checkRef(scope, refId);
  return { scope, refId: ref, items: await listFaqsFor(scope, ref) };
}

/** Replaces the whole ordered list for one page (as the college FAQ editor does). */
export async function replaceFaqs(actor: AuditActor, scope: FaqScope, refId: string | null | undefined, items: FaqItemInput[]) {
  const ref = await checkRef(scope, refId);
  const errors: FieldError[] = [];
  if (items.length > MAX_FAQS) errors.push({ path: "items", message: `Keep it to ${MAX_FAQS} questions or fewer.` });
  items.forEach((it, i) => {
    if (!it.question.trim()) errors.push({ path: `items[${i}].question`, message: "Write the question." });
    if (!it.answer.trim()) errors.push({ path: `items[${i}].answer`, message: "Write the answer." });
    errors.push(...markdownProblems(`items[${i}].question`, it.question, 300), ...markdownProblems(`items[${i}].answer`, it.answer, 4000));
  });
  if (errors.length) fail(errors);

  const before = await listFaqsFor(scope, ref);
  await prisma.$transaction(async (tx) => {
    await tx.faq.deleteMany({ where: { scope, refId: ref } });
    if (items.length) {
      await tx.faq.createMany({ data: items.map((it, i) => ({ scope, refId: ref, question: it.question.trim(), answer: it.answer.trim(), isPublished: it.isPublished ?? true, sort: i })) });
    }
    await audit(tx, {
      actor, action: "faq.replace", entityType: "Faq", entityId: `${scope}:${ref ?? "-"}`,
      before: before.map((f) => ({ question: f.question, isPublished: f.isPublished })), after: items.map((f) => ({ question: f.question, isPublished: f.isPublished ?? true })),
    });
  });
  return listFaqsAdmin(scope, ref);
}

/** Published FAQs of one page, for public pages. */
export async function listPublicFaqs(scope: FaqScope, refId: string | null) {
  const rows = await prisma.faq.findMany({ where: { scope, refId, isPublished: true }, orderBy: [{ sort: "asc" }, { id: "asc" }], select: { question: true, answer: true } });
  return rows;
}

/** Public lookup by page slug (`ref`), so the frontend never needs ids. Unknown or unpublished pages answer with an empty list. */
export async function publicFaqsBySlug(scope: FaqScope, ref?: string) {
  if (!NEEDS_REF.has(scope)) return { items: await listPublicFaqs(scope, null) };
  if (!ref) fail([{ path: "ref", message: `${scope} FAQs need the page's slug in ref.` }]);
  const slug = ref!.toLowerCase();
  let refId: string | null = null;
  if (scope === "COUNTRY") refId = (await prisma.country.findFirst({ where: { slug, status: "LIVE", content: { is: { status: "PUBLISHED" } } }, select: { id: true } }))?.id ?? null;
  else if (scope === "STATE") refId = (await prisma.state.findFirst({ where: { slug, isLive: true, counselling: { is: { status: "PUBLISHED" } } }, select: { id: true } }))?.id ?? null;
  else if (scope === "GUIDE") refId = (await prisma.contentPage.findFirst({ where: { slug, kind: "GUIDE", status: "PUBLISHED" }, select: { id: true } }))?.id ?? null;
  return { items: refId ? await listPublicFaqs(scope, refId) : [] };
}
