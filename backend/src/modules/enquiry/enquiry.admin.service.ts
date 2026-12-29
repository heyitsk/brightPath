import type { DeliveryChannel, DeliveryStatus, EnquirySource, EnquiryStatus, Prisma } from "../../generated/prisma/client";
import { audit, type AuditActor } from "../../lib/audit";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { deliveryAdapters } from "./delivery";
import { rankLine } from "./delivery/content";
import type { EnquiryContext } from "./delivery/types";
import { queueWithin, type DeliveryChannelName } from "./enquiry.queue";
import { requeueDelivery } from "./enquiry.worker";
import { phoneOtpState } from "./otp/otp.service";
import { maskPhone } from "./phone";

// The staff side of enquiries (plan step 6c): the list, one enquiry, status and assignee, notes,
// the badge numbers, and failed deliveries. COUNSELLOR and ADMIN only (D-252). The list shows a
// masked phone; the full number is only on the detail page, and opening it is audited.

export const ALL_STATUSES: EnquiryStatus[] = ["NEW", "CONTACTED", "CALLBACK_SCHEDULED", "CLOSED_WON", "CLOSED_LOST", "SPAM"];
const CHANNELS: DeliveryChannelName[] = ["GOOGLE_SHEET", "EMAIL"];

export interface ListFilters {
  status?: EnquiryStatus;
  source?: EnquirySource;
  /** "me" = assigned to the caller, "none" = not assigned, or a staff id. */
  assignee?: string;
  from?: string;
  to?: string;
  isRepeat?: boolean;
  deliveryFailed?: boolean;
  q?: string;
  limit?: number;
  cursor?: string;
}

// ---- paging: newest first; the cursor is the received time and id of the last row ----
function encodeCursor(r: { createdAt: Date; id: string }) {
  return Buffer.from(`${r.createdAt.toISOString()}|${r.id}`).toString("base64url");
}
function decodeCursor(cursor: string): { at: Date; id: string } {
  const [at, id] = Buffer.from(cursor, "base64url").toString().split("|");
  const d = new Date(at ?? "");
  if (!id || Number.isNaN(d.getTime())) throw AppError.invalid("That page marker is not valid.", [{ path: "cursor", message: "Use the nextCursor value from the previous page." }]);
  return { at: d, id };
}

function dateParam(value: string | undefined, path: string, endOfDay: boolean): Date | undefined {
  if (!value) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+05:30` : value);
  if (Number.isNaN(d.getTime())) throw AppError.invalid("That date is not valid.", [{ path, message: "Use a date such as 2026-12-01." }]);
  return d;
}

/** Everything but the status, so `counts` can label every tab with the same filters. */
function baseWhere(f: ListFilters, me: string): Prisma.EnquiryWhereInput {
  const and: Prisma.EnquiryWhereInput[] = [];
  if (f.source) and.push({ source: f.source });
  if (f.assignee === "me") and.push({ assignedToId: me });
  else if (f.assignee === "none") and.push({ assignedToId: null });
  else if (f.assignee) and.push({ assignedToId: f.assignee });
  const from = dateParam(f.from, "from", false);
  const to = dateParam(f.to, "to", true);
  if (from || to) and.push({ createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } });
  if (f.isRepeat !== undefined) and.push({ isRepeat: f.isRepeat });
  if (f.deliveryFailed) and.push({ deliveries: { some: { status: "FAILED" } }, anonymisedAt: null });
  const q = f.q?.trim();
  if (q) {
    const digits = q.replace(/[\s\-+()]/g, "");
    if (/^\d+$/.test(digits)) {
      if (digits.length < 4) throw AppError.invalid("Type at least the last 4 digits of the phone number.", [{ path: "q", message: "Type at least the last 4 digits of the phone number." }]);
      and.push({ phoneE164: { endsWith: digits.slice(-10) } });
    } else {
      and.push({ name: { contains: q, mode: "insensitive" } });
    }
  }
  return and.length ? { AND: and } : {};
}

const person = (s: { id: string; name: string } | null) => (s ? { id: s.id, name: s.name } : null);
const ctx = (json: unknown) => (json ?? {}) as EnquiryContext;

/** "AIR 15 to 44 (NEET 2024)" style line, without the leading score part when there is a rank. */
function rankSummary(context: EnquiryContext): string | null {
  return rankLine({ context });
}

const listInclude = {
  assignedTo: { select: { id: true, name: true } },
  deliveries: { select: { channel: true, status: true }, orderBy: { channel: "asc" } },
} satisfies Prisma.EnquiryInclude;
type ListRow = Prisma.EnquiryGetPayload<{ include: typeof listInclude }>;

function listRow(e: ListRow) {
  return {
    id: e.id,
    receivedAt: e.createdAt.toISOString(),
    name: e.name,
    phoneMasked: maskPhone(e.phoneE164),
    phoneVerified: e.phoneVerifiedAt !== null,
    city: e.city,
    source: e.source,
    status: e.status,
    assignedTo: person(e.assignedTo),
    rankSummary: rankSummary(ctx(e.context)),
    isRepeat: e.isRepeat,
    anonymised: e.anonymisedAt !== null,
    deliveries: e.deliveries.map((d) => ({ channel: d.channel, status: d.status })),
  };
}

export async function listEnquiries(staff: { id: string }, f: ListFilters) {
  const limit = f.limit ?? 25;
  const base = baseWhere(f, staff.id);
  const where: Prisma.EnquiryWhereInput = { AND: [base, ...(f.status ? [{ status: f.status }] : [])] };
  if (f.cursor) {
    const c = decodeCursor(f.cursor);
    (where.AND as Prisma.EnquiryWhereInput[]).push({ OR: [{ createdAt: { lt: c.at } }, { createdAt: c.at, id: { lt: c.id } }] });
  }
  const [rows, grouped] = await Promise.all([
    prisma.enquiry.findMany({ where, include: listInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1 }),
    prisma.enquiry.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
  ]);
  const page = rows.slice(0, limit);
  const counts = Object.fromEntries(ALL_STATUSES.map((s) => [s, grouped.find((g) => g.status === s)?._count._all ?? 0]));
  return { items: page.map(listRow), nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]!) : null, counts };
}

const detailInclude = {
  assignedTo: { select: { id: true, name: true } },
  deliveries: { orderBy: { channel: "asc" } },
  notes: { orderBy: { createdAt: "desc" }, include: { staff: { select: { id: true, name: true } } } },
} satisfies Prisma.EnquiryInclude;
type DetailRow = Prisma.EnquiryGetPayload<{ include: typeof detailInclude }>;

async function detailDto(e: DetailRow) {
  const others = e.phoneE164
    ? await prisma.enquiry.findMany({
        where: { phoneE164: e.phoneE164, id: { not: e.id } },
        select: { id: true, createdAt: true, source: true, status: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];
  return {
    id: e.id,
    receivedAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    name: e.name,
    phone: e.phoneE164,
    phoneVerifiedAt: e.phoneVerifiedAt?.toISOString() ?? null,
    city: e.city,
    message: e.message,
    source: e.source,
    status: e.status,
    assignedTo: person(e.assignedTo),
    rankSummary: rankSummary(ctx(e.context)),
    context: ctx(e.context) as unknown as Record<string, unknown>,
    pageUrl: e.pageUrl,
    userAgent: e.userAgent,
    consent: { textVersion: e.consentTextVersion, at: e.consentAt.toISOString() },
    isRepeat: e.isRepeat,
    repeatOfId: e.repeatOfId,
    anonymisedAt: e.anonymisedAt?.toISOString() ?? null,
    deliveries: e.deliveries.map((d) => ({
      id: d.id,
      channel: d.channel,
      status: d.status,
      attempts: d.attempts,
      lastError: d.lastError,
      sentAt: d.sentAt?.toISOString() ?? null,
      externalRef: d.externalRef,
      updatedAt: d.updatedAt.toISOString(),
    })),
    notes: e.notes.map(noteDto),
    samePhone: others.map((o) => ({ id: o.id, receivedAt: o.createdAt.toISOString(), source: o.source, status: o.status })),
  };
}

type NoteRow = DetailRow["notes"][number];
function noteDto(n: NoteRow) {
  return { id: n.id, body: n.body, createdAt: n.createdAt.toISOString(), author: person(n.staff) };
}

async function load(id: string) {
  const e = await prisma.enquiry.findUnique({ where: { id }, include: detailInclude });
  if (!e) throw AppError.notFound("We could not find that enquiry.");
  return e;
}

/** Opening an enquiry shows the student's phone number, so it is written to the audit log. */
export async function getEnquiry(actor: AuditActor, id: string) {
  const e = await load(id);
  await audit(prisma, { actor, action: "enquiry.view", entityType: "Enquiry", entityId: id });
  return detailDto(e);
}

export async function updateEnquiry(actor: AuditActor, id: string, input: { status?: EnquiryStatus; assignedToId?: string | null }) {
  const before = await prisma.enquiry.findUnique({ where: { id }, select: { status: true, assignedToId: true } });
  if (!before) throw AppError.notFound("We could not find that enquiry.");
  if (input.assignedToId) {
    const s = await prisma.staffUser.findUnique({ where: { id: input.assignedToId }, select: { isActive: true } });
    if (!s?.isActive) throw AppError.invalid("Choose an active staff member.", [{ path: "assignedToId", message: "Choose an active staff member." }]);
  }
  await prisma.$transaction(async (tx) => {
    const after = await tx.enquiry.update({ where: { id }, data: { status: input.status, assignedToId: input.assignedToId }, select: { status: true, assignedToId: true } });
    await audit(tx, { actor, action: "enquiry.update", entityType: "Enquiry", entityId: id, before, after });
  });
  return detailDto(await load(id));
}

export async function addNote(actor: AuditActor, id: string, body: string) {
  const text = body.trim();
  if (text.length === 0) throw AppError.invalid("Write something in the note.", [{ path: "body", message: "Write something in the note." }]);
  const e = await prisma.enquiry.findUnique({ where: { id }, select: { anonymisedAt: true } });
  if (!e) throw AppError.notFound("We could not find that enquiry.");
  if (e.anonymisedAt) throw AppError.conflict("This enquiry was anonymised, so notes cannot be added.");
  const note = await prisma.$transaction(async (tx) => {
    const n = await tx.enquiryNote.create({ data: { enquiryId: id, staffId: actor.id, body: text }, include: { staff: { select: { id: true, name: true } } } });
    await audit(tx, { actor, action: "enquiry.note", entityType: "Enquiry", entityId: id, after: { noteId: n.id } }); // the text itself is not copied into the log
    return n;
  });
  return noteDto(note);
}

/** Whether each channel can send, with the reason when it cannot. */
export async function channelStates() {
  return Promise.all(
    CHANNELS.map(async (channel) => {
      const reason = await deliveryAdapters[channel].notReadyReason();
      return { channel, ready: reason === null, reason };
    }),
  );
}

export async function enquiryStats(now = new Date()) {
  const [grouped, newLast24h, failed] = await Promise.all([
    prisma.enquiry.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.enquiry.count({ where: { status: "NEW", createdAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
    prisma.enquiryDelivery.count({ where: { status: "FAILED", enquiry: { anonymisedAt: null } } }),
  ]);
  const byStatus = Object.fromEntries(ALL_STATUSES.map((s) => [s, grouped.find((g) => g.status === s)?._count._all ?? 0])) as Record<EnquiryStatus, number>;
  return { new: byStatus.NEW, newLast24h, byStatus, failedDeliveries: failed, channels: await channelStates(), phoneOtp: await phoneOtpState() };
}

// ---- deliveries ----

export async function listDeliveries(f: { status?: DeliveryStatus; channel?: DeliveryChannel; limit?: number; cursor?: string }) {
  const limit = f.limit ?? 50;
  const where: Prisma.EnquiryDeliveryWhereInput = { status: f.status ?? "FAILED", ...(f.channel ? { channel: f.channel } : {}), enquiry: { anonymisedAt: null } };
  if (f.cursor) where.id = { lt: f.cursor };
  const rows = await prisma.enquiryDelivery.findMany({
    where,
    include: { enquiry: { select: { id: true, name: true, createdAt: true } } },
    orderBy: { id: "desc" },
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  return {
    items: page.map((d) => ({
      id: d.id,
      channel: d.channel,
      status: d.status,
      attempts: d.attempts,
      lastError: d.lastError,
      updatedAt: d.updatedAt.toISOString(),
      enquiry: { id: d.enquiry.id, name: d.enquiry.name, receivedAt: d.enquiry.createdAt.toISOString() },
    })),
    nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
  };
}

/** Reset to PENDING and queue again. If Redis does not answer, the sweep sends it within 10 minutes. */
async function resetAndQueue(ids: string[]): Promise<{ deliveries: Array<{ enquiryId: string; channel: DeliveryChannelName }>; queued: boolean }> {
  const rows = await prisma.enquiryDelivery.findMany({ where: { id: { in: ids } }, select: { enquiryId: true, channel: true } });
  await prisma.enquiryDelivery.updateMany({ where: { id: { in: ids } }, data: { status: "PENDING", attempts: 0, lastError: null } });
  const queued = await queueWithin("delivery retry; the sweep sends it later", { deliveryIds: ids.slice(0, 20) }, async () => {
    for (const r of rows) await requeueDelivery(r.enquiryId, r.channel);
  });
  return { deliveries: rows, queued };
}

export async function retryDelivery(actor: AuditActor, id: string) {
  const d = await prisma.enquiryDelivery.findUnique({ where: { id }, include: { enquiry: { select: { anonymisedAt: true } } } });
  if (!d) throw AppError.notFound("We could not find that delivery.");
  if (d.enquiry.anonymisedAt) throw AppError.conflict("This enquiry was anonymised, so it is not sent.");
  if (d.status === "SENT") throw AppError.conflict("This delivery was already sent.");
  const { queued } = await resetAndQueue([id]);
  await audit(prisma, { actor, action: "enquiry-delivery.retry", entityType: "EnquiryDelivery", entityId: id, before: { status: d.status, attempts: d.attempts, lastError: d.lastError } });
  return { queued };
}

export async function retryFailed(actor: AuditActor) {
  const rows = await prisma.enquiryDelivery.findMany({ where: { status: "FAILED", enquiry: { anonymisedAt: null } }, select: { id: true }, take: 1000 });
  if (rows.length === 0) return { retried: 0, queued: true };
  const { queued } = await resetAndQueue(rows.map((r) => r.id));
  await audit(prisma, { actor, action: "enquiry-delivery.retry-failed", entityType: "EnquiryDelivery", entityId: "all", after: { count: rows.length } });
  return { retried: rows.length, queued };
}
