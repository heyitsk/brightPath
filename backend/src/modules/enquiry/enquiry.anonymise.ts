import { audit, type AuditActor } from "../../lib/audit";
import { logger } from "../../lib/logger";
import { prisma } from "../../lib/prisma";
import { getSetting } from "../site/site.service";
import { enquiryQueueHooks, queueWithin } from "./enquiry.queue";

// Anonymising an enquiry (plan step 6c): for a student who asks to be erased, and for the daily
// retention job. What identifies the student goes; what staff count (source, dates, status, the
// score and rank) stays. Notes are deleted because counsellors write names and numbers in them.
// The student's Sheet row is blanked by a queued job; an email already sent cannot be recalled.

export const ANONYMISED_NAME = "Anonymised";
const NOT_SENT = "Not sent: the enquiry was anonymised first.";
const RETENTION_BATCH = 200;

export interface AnonymiseResult {
  /** Enquiries anonymised by this call (0 when they all were already). */
  anonymised: number;
  /** Sheet rows to clear: queued, or not queued because Redis did not answer (clear them by hand). */
  sheetRows: { queued: number; notQueued: number };
}

/**
 * Anonymise these enquiries in one transaction, then queue the Sheet clean-up. Enquiries already
 * anonymised are skipped. `actor` null = the retention job (it writes one summary audit entry).
 */
export async function anonymiseEnquiries(ids: string[], actor: AuditActor | null, auditAction = "enquiry.anonymise"): Promise<AnonymiseResult> {
  const sheetIds = await prisma.$transaction(async (tx) => {
    const rows = await tx.enquiry.findMany({ where: { id: { in: ids }, anonymisedAt: null }, select: { id: true } });
    const todo = rows.map((r) => r.id);
    if (todo.length === 0) return { todo, sheet: [] as string[] };

    // A Sheet row may exist if the row was sent, or if an attempt was made (a timed-out append can still have landed).
    const sheet = await tx.enquiryDelivery.findMany({
      where: { enquiryId: { in: todo }, channel: "GOOGLE_SHEET", OR: [{ status: "SENT" }, { attempts: { gt: 0 } }] },
      select: { enquiryId: true },
    });

    const now = new Date();
    await tx.enquiry.updateMany({
      where: { id: { in: todo } },
      data: { name: ANONYMISED_NAME, phoneE164: null, phoneVerifiedAt: null, city: null, message: null, ipHash: null, userAgent: null, pageUrl: null, idempotencyKey: null, anonymisedAt: now },
    });
    // The only free text in the context is what the student typed into the Finder's search box.
    await tx.$executeRaw`UPDATE enquiries SET context = context - 'searchText' WHERE id = ANY(${todo}::uuid[])`;
    await tx.enquiryNote.deleteMany({ where: { enquiryId: { in: todo } } });
    await tx.enquiryDelivery.updateMany({ where: { enquiryId: { in: todo }, status: { not: "SENT" } }, data: { status: "FAILED", lastError: NOT_SENT } });

    if (actor) {
      for (const id of todo) await audit(tx, { actor, action: auditAction, entityType: "Enquiry", entityId: id });
    } else {
      await audit(tx, { actor: null, action: auditAction, entityType: "Enquiry", entityId: "retention", after: { count: todo.length } });
    }
    return { todo, sheet: sheet.map((s) => s.enquiryId) };
  });

  let queued = 0;
  if (sheetIds.sheet.length > 0) {
    const ok = await queueWithin("Sheet row clean-up after anonymising; clear the rows by hand", { enquiryIds: sheetIds.sheet }, () => enquiryQueueHooks.addErasures(sheetIds.sheet));
    if (ok) queued = sheetIds.sheet.length;
  }
  return { anonymised: sheetIds.todo.length, sheetRows: { queued, notQueued: sheetIds.sheet.length - queued } };
}

/** Every enquiry from the same phone as this one (a student asking to be erased means all of them). */
export async function samePhoneIds(enquiryId: string): Promise<string[] | null> {
  const e = await prisma.enquiry.findUnique({ where: { id: enquiryId }, select: { id: true, phoneE164: true } });
  if (!e) return null;
  if (!e.phoneE164) return [e.id];
  const rows = await prisma.enquiry.findMany({ where: { phoneE164: e.phoneE164 }, select: { id: true } });
  return rows.map((r) => r.id);
}

/** The date before which enquiries are anonymised: `enquiry.retentionMonths` (default 24) before now. */
export async function retentionCutoff(now = new Date()): Promise<Date> {
  const months = (await getSetting<number>("enquiry.retentionMonths")) ?? 24;
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return cutoff;
}

/** The daily retention job: anonymise every enquiry received before the cut-off. */
export async function applyRetention(now = new Date()): Promise<{ anonymised: number; cutoff: Date }> {
  const cutoff = await retentionCutoff(now);
  let total = 0;
  for (;;) {
    const batch = await prisma.enquiry.findMany({ where: { createdAt: { lt: cutoff }, anonymisedAt: null }, select: { id: true }, orderBy: { createdAt: "asc" }, take: RETENTION_BATCH });
    if (batch.length === 0) break;
    const r = await anonymiseEnquiries(
      batch.map((b) => b.id),
      null,
      "enquiry.retention",
    );
    total += r.anonymised;
    if (r.anonymised === 0) break; // nothing changed: stop rather than loop
  }
  if (total > 0) logger.info({ anonymised: total, cutoff }, "enquiry retention anonymised old enquiries");
  return { anonymised: total, cutoff };
}
