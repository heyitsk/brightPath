import { randomUUID } from "node:crypto";
import type { Static } from "elysia";
import { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { prisma } from "../../lib/prisma";
import { pageWhere } from "../college/college.public.service";
import { getRank } from "../neet/neet.service";
import { getActiveDisclaimers } from "../site/site.service";
import { enqueueDeliveries, type DeliveryChannelName } from "./enquiry.queue";
import type { CreateEnquiryBody } from "./enquiry.schemas";
import { checkForm } from "./enquiry.form";
import { phoneOtpState } from "./otp/otp.service";
import { phoneVerifiedAt } from "./otp/phone-proof";
import { normaliseIndianMobile } from "./phone";
import { signUnlockToken } from "./unlock-token";

// POST /enquiries (plan §5.4). Order of work: check the form, drop bots quietly, work out the rank
// on the server, then save the enquiry and its two deliveries in one transaction, queue the
// deliveries, and answer at once. The student never waits on Google or Resend.

type Body = Static<typeof CreateEnquiryBody>;

export const CHANNELS: DeliveryChannelName[] = ["GOOGLE_SHEET", "EMAIL"];
/** The same phone again within this window gets the existing enquiry back (a second tap, a back button). */
export const SAME_PHONE_WINDOW_MS = 10 * 60_000;
/** At most this many enquiries are stored per phone per day; past that the latest is returned. */
export const PER_PHONE_PER_DAY = 3;

export interface RequestMeta {
  ipHash: string | null;
  userAgent: string | null;
  idempotencyKey: string | null;
  /** The X-Phone-Proof header, from POST /enquiries/otp/verify. */
  phoneProof?: string | null;
}

export interface EnquiryReceived {
  enquiryId: string;
  receivedAt: string;
  alreadyReceived: boolean;
  unlockToken: string | null;
  unlockExpiresAt: string | null;
}

function answer(id: string, receivedAt: Date, alreadyReceived: boolean, unlock: boolean): EnquiryReceived {
  const signed = unlock ? signUnlockToken(id, receivedAt) : null;
  return { enquiryId: id, receivedAt: receivedAt.toISOString(), alreadyReceived, unlockToken: signed?.token ?? null, unlockExpiresAt: signed?.expiresAt.toISOString() ?? null };
}

/** A path on this site or an https address; anything else is dropped (it is only a hint for staff). */
function cleanPageUrl(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  if (/^\/(?!\/)\S*$/.test(v)) return v;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

const unique = (xs: string[] | undefined) => [...new Set((xs ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean))];

/** The context the student's page sent, with slugs checked against live data and the rank worked out here. */
async function buildContext(ctx: Body["context"]) {
  const c = ctx ?? {};
  const [colleges, countries, state] = await Promise.all([
    unique(c.collegeSlugs).length ? prisma.college.findMany({ where: { AND: [pageWhere, { slug: { in: unique(c.collegeSlugs) } }] }, select: { slug: true } }) : [],
    unique(c.countrySlugs).length ? prisma.country.findMany({ where: { slug: { in: unique(c.countrySlugs) } }, select: { slug: true } }) : [],
    c.homeStateSlug ? prisma.state.findUnique({ where: { slug: c.homeStateSlug.trim().toLowerCase() }, select: { slug: true } }) : null,
  ]);
  const keepOrder = (wanted: string[], found: Array<{ slug: string }>) => wanted.filter((s) => found.some((f) => f.slug === s));

  let rank: Record<string, unknown> | null = null;
  let rankNote: string | null = null;
  if (c.score !== undefined && c.category) {
    try {
      const { result } = await getRank({ score: c.score, category: c.category, pwd: c.pwd ?? false });
      rank = {
        year: result.year,
        outcome: result.outcome,
        allIndiaRank: result.allIndiaRank,
        categoryRank: result.categoryRank,
        approximate: result.approximate,
        qualified: result.qualification.qualified,
      };
    } catch (err) {
      if (err instanceof AppError && err.code === "NOT_PUBLISHED_YET") rankNote = "Rank not worked out: NEET rank data is not published yet.";
      else {
        logger.warn({ err: (err as Error).message }, "rank for enquiry failed");
        rankNote = "Rank not worked out: the rank tool could not answer.";
      }
    }
  } else if (c.score !== undefined) {
    rankNote = "Rank not worked out: no category was given.";
  }

  return {
    score: c.score ?? null,
    category: c.category ?? null,
    pwd: c.pwd ?? null,
    rank,
    rankNote,
    budgetInr: c.budgetInr ?? null,
    homeStateSlug: state?.slug ?? null,
    studyPreference: c.studyPreference ?? null,
    countrySlugs: keepOrder(unique(c.countrySlugs), countries),
    collegeSlugs: keepOrder(unique(c.collegeSlugs), colleges),
    searchText: c.searchText?.trim() || null,
  };
}

/** Returns the answer and whether a new enquiry was stored (201) or an existing one returned (200). */
export async function createEnquiry(body: Body, meta: RequestMeta): Promise<{ created: boolean; body: EnquiryReceived }> {
  const { inForce: codesInForce } = await phoneOtpState();
  const typed = normaliseIndianMobile(body.phone);
  const verifiedAt = typed ? phoneVerifiedAt(meta.phoneProof, typed) : null;
  const isUnlock = body.source === "FINDER_UNLOCK";
  // With codes in force, the unlock form must bring proof that the number was confirmed (D-300).
  const missingProof = codesInForce && isUnlock && !verifiedAt;
  const form = checkForm(
    body,
    { city: !(isUnlock && (codesInForce || verifiedAt)) },
    missingProof
      ? [{ path: "phoneProof", message: meta.phoneProof ? "Your number needs to be confirmed again. Ask for a new code." : "Your number needs to be confirmed with a code first. Please reload the page." }]
      : [],
  );
  // Every way out below goes through this: with codes in force, only a confirmed number unlocks the
  // Finder, whichever form was sent and even when the enquiry is one we already had.
  const unlock = !codesInForce || verifiedAt !== null;

  // Honeypot: people never see the field, so anything in it is a bot. It gets an ordinary-looking
  // answer and nothing is saved, so it learns nothing.
  if (body.website?.trim()) {
    logger.info({ source: body.source }, "enquiry honeypot filled; not saved");
    return { created: true, body: answer(randomUUID(), new Date(), false, !codesInForce) };
  }

  /** Marks an enquiry we already had as confirmed. Only ever one with this same number. */
  const confirm = async (db: Prisma.TransactionClient, id: string) => {
    if (verifiedAt) await db.enquiry.updateMany({ where: { id, phoneE164: form.phone, phoneVerifiedAt: null }, data: { phoneVerifiedAt: verifiedAt } });
  };

  let idempotencyKey = meta.idempotencyKey;
  if (idempotencyKey) {
    const same = await prisma.enquiry.findUnique({ where: { idempotencyKey }, select: { id: true, createdAt: true, phoneE164: true } });
    if (same && verifiedAt && same.phoneE164 !== form.phone) {
      // A confirmed number that is not the one saved under this key: a different enquiry, so save it.
      idempotencyKey = null;
    } else if (same) {
      await confirm(prisma, same.id);
      return { created: false, body: answer(same.id, same.createdAt, true, unlock) };
    }
  }

  const [context, disclaimers] = await Promise.all([buildContext(body.context), getActiveDisclaimers()]);
  const now = new Date();

  let result: { id: string; createdAt: Date; created: boolean };
  try {
    result = await prisma.$transaction(async (tx) => {
      // One enquiry per phone at a time: a second request with the same number waits here, so the
      // checks below see the first one's row.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`enquiry:${form.phone}`}))`;

      const latest = await tx.enquiry.findFirst({ where: { phoneE164: form.phone }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } });
      if (latest && now.getTime() - latest.createdAt.getTime() < SAME_PHONE_WINDOW_MS) {
        await confirm(tx, latest.id);
        return { ...latest, created: false };
      }

      const today = await tx.enquiry.count({ where: { phoneE164: form.phone, createdAt: { gte: new Date(now.getTime() - 86_400_000) } } });
      if (latest && today >= PER_PHONE_PER_DAY) {
        logger.warn({ enquiryId: latest.id }, "per-phone daily enquiry limit reached; returning the latest");
        await confirm(tx, latest.id);
        return { ...latest, created: false };
      }

      const first = latest
        ? await tx.enquiry.findFirst({ where: { phoneE164: form.phone }, orderBy: { createdAt: "asc" }, select: { id: true } })
        : null;

      const row = await tx.enquiry.create({
        data: {
          name: form.name,
          phoneE164: form.phone,
          phoneVerifiedAt: verifiedAt,
          city: form.city,
          message: form.message,
          source: body.source,
          consent: true,
          consentTextVersion: disclaimers["ENQUIRY_CONSENT"]?.version ?? 0,
          consentAt: now,
          context: context as Prisma.InputJsonValue,
          pageUrl: cleanPageUrl(body.pageUrl),
          ipHash: meta.ipHash,
          userAgent: meta.userAgent?.slice(0, 300) ?? null,
          isRepeat: Boolean(first),
          repeatOfId: first?.id ?? null,
          idempotencyKey,
          deliveries: { create: CHANNELS.map((channel) => ({ channel })) },
        },
        select: { id: true, createdAt: true },
      });
      return { ...row, created: true };
    });
  } catch (err) {
    // Two requests with the same Idempotency-Key at the same moment: the loser returns the winner's row.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && idempotencyKey) {
      const same = await prisma.enquiry.findUnique({ where: { idempotencyKey }, select: { id: true, createdAt: true } });
      if (same) {
        await confirm(prisma, same.id);
        return { created: false, body: answer(same.id, same.createdAt, true, unlock) };
      }
    }
    throw err;
  }

  if (result.created) {
    await enqueueDeliveries(result.id, CHANNELS);
    logger.info({ enquiryId: result.id, source: body.source }, "enquiry received");
  }
  return { created: result.created, body: answer(result.id, result.createdAt, !result.created, unlock) };
}
