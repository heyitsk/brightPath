import { UnrecoverableError, Worker, type Job } from "bullmq";
import { bullConnection } from "../../lib/redis";
import { logger } from "../../lib/logger";
import { prisma } from "../../lib/prisma";
import { deliveryAdapters } from "./delivery";
import { PermanentDeliveryError, type EnquiryContext, type EnquiryForDelivery } from "./delivery/types";
import { applyRetention } from "./enquiry.anonymise";
import { deliveryJobId, ENQUIRY_QUEUE, enquiryQueue, type DeliverJobData, type DeliveryChannelName, type EraseJobData } from "./enquiry.queue";

// The worker side of enquiry delivery (plan §5.4 steps 4–6). Each channel is its own job and is
// retried on its own (8 attempts, exponential from 30 s, about 2 hours). The database row is the
// record staff see: PENDING while waiting or retrying, SENT, or FAILED once retries run out or the
// provider refuses for good. A channel that is not set up yet leaves its deliveries PENDING without
// using attempts; the sweep sends them once the channel is ready.

export const DEFAULT_MAX_ATTEMPTS = 8;
/** The sweep leaves a delivery alone this long after it was created (its own job is likely still on the way). */
export const SWEEP_GRACE_MS = 5 * 60_000;
const SWEEP_EVERY_MS = 10 * 60_000;
const SWEEP_SCHEDULER_ID = "enquiry-sweep";
const RETENTION_SCHEDULER_ID = "enquiry-retention";
const DAY_MS = 86_400_000;
const LIVE_STATES = new Set(["waiting", "delayed", "active", "prioritized", "waiting-children"]);

export type DeliveryOutcome = "sent" | "already-sent" | "not-ready" | "skipped";

const trimError = (m: string) => m.slice(0, 500);

/**
 * One attempt to deliver one enquiry on one channel. Throws when the attempt failed, so BullMQ
 * retries it; throws UnrecoverableError when retrying cannot help.
 */
export async function deliverOnce(enquiryId: string, channel: DeliveryChannelName, attempt: { attemptsMade: number; maxAttempts: number }): Promise<DeliveryOutcome> {
  const delivery = await prisma.enquiryDelivery.findUnique({ where: { enquiryId_channel: { enquiryId, channel } }, include: { enquiry: true } });
  if (!delivery) return "skipped"; // the enquiry was deleted
  if (delivery.status === "SENT") return "already-sent";

  const e = delivery.enquiry;
  if (e.anonymisedAt) {
    await prisma.enquiryDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: "Not sent: the enquiry was anonymised first." } });
    return "skipped";
  }

  const adapter = deliveryAdapters[channel];
  const reason = await adapter.notReadyReason();
  if (reason) {
    await prisma.enquiryDelivery.update({ where: { id: delivery.id }, data: { status: "PENDING", lastError: `Not set up yet: ${reason}` } });
    return "not-ready";
  }

  await prisma.enquiryDelivery.update({ where: { id: delivery.id }, data: { attempts: { increment: 1 } } });
  const payload: EnquiryForDelivery = {
    id: e.id,
    receivedAt: e.createdAt,
    name: e.name,
    phoneE164: e.phoneE164,
    city: e.city,
    message: e.message,
    source: e.source,
    status: e.status,
    isRepeat: e.isRepeat,
    pageUrl: e.pageUrl,
    context: (e.context ?? {}) as EnquiryContext,
  };

  try {
    const { externalRef } = await adapter.send(payload);
    await prisma.enquiryDelivery.update({ where: { id: delivery.id }, data: { status: "SENT", sentAt: new Date(), externalRef, lastError: null } });
    return "sent";
  } catch (err) {
    const message = (err as Error).message || "Unknown error";
    const permanent = err instanceof PermanentDeliveryError;
    const final = permanent || attempt.attemptsMade + 1 >= attempt.maxAttempts;
    await prisma.enquiryDelivery.update({ where: { id: delivery.id }, data: { status: final ? "FAILED" : "PENDING", lastError: trimError(message) } });
    logger.warn({ enquiryId, channel, attempt: attempt.attemptsMade + 1, final, err: message }, "enquiry delivery failed");
    if (permanent) throw new UnrecoverableError(message);
    throw err;
  }
}

/** Queue one delivery again. Replaces a finished or failed job with the same id; leaves a waiting one alone. */
export async function requeueDelivery(enquiryId: string, channel: DeliveryChannelName): Promise<boolean> {
  const q = enquiryQueue();
  const id = deliveryJobId(enquiryId, channel);
  const job = await q.getJob(id);
  if (job) {
    if (LIVE_STATES.has(await job.getState())) return false;
    await job.remove();
  }
  await q.add("deliver", { enquiryId, channel } satisfies DeliverJobData, { jobId: id });
  return true;
}

/**
 * Queue every PENDING delivery whose channel is ready and that has no job on the way: covers a
 * Redis outage when the enquiry arrived, a Redis restart, and channels set up after enquiries came in.
 */
export async function sweepPendingDeliveries(now = new Date()): Promise<{ queued: number; notReady: DeliveryChannelName[] }> {
  const channels = Object.keys(deliveryAdapters) as DeliveryChannelName[];
  const ready: DeliveryChannelName[] = [];
  const notReady: DeliveryChannelName[] = [];
  for (const c of channels) ((await deliveryAdapters[c].notReadyReason()) ? notReady : ready).push(c);
  if (ready.length === 0) return { queued: 0, notReady };

  const rows = await prisma.enquiryDelivery.findMany({
    where: { status: "PENDING", channel: { in: ready }, createdAt: { lte: new Date(now.getTime() - SWEEP_GRACE_MS) }, enquiry: { anonymisedAt: null } },
    select: { enquiryId: true, channel: true },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  let queued = 0;
  for (const r of rows) if (await requeueDelivery(r.enquiryId, r.channel)) queued++;
  return { queued, notReady };
}

/** Anonymising: blank the student's row in the Sheet. Throws (and so retries) while the Sheet cannot be reached. */
export async function eraseSheetRow(enquiryId: string): Promise<{ erased: boolean }> {
  const adapter = deliveryAdapters.GOOGLE_SHEET;
  const reason = await adapter.notReadyReason();
  if (reason) throw new Error(`Cannot clear the Sheet row yet: ${reason}`);
  return adapter.erase ? adapter.erase(enquiryId) : { erased: false };
}

type JobData = DeliverJobData | EraseJobData | Record<string, never>;

async function handleJob(job: Job<JobData>) {
  if (job.name === "sweep") {
    const result = await sweepPendingDeliveries();
    if (result.queued > 0) logger.info(result, "enquiry sweep queued pending deliveries");
    return result;
  }
  if (job.name === "retention") return applyRetention();
  if (job.name === "erase-sheet-row") return eraseSheetRow((job.data as EraseJobData).enquiryId);
  const { enquiryId, channel } = job.data as DeliverJobData;
  return deliverOnce(enquiryId, channel, { attemptsMade: job.attemptsMade, maxAttempts: job.opts.attempts ?? DEFAULT_MAX_ATTEMPTS });
}

/** Called once by the worker process. */
export async function startEnquiryWorker(): Promise<{ worker: Worker; stop: () => Promise<void> }> {
  const worker = new Worker<JobData>(ENQUIRY_QUEUE, handleJob, { connection: bullConnection, concurrency: 4 });
  worker.on("failed", (job, err) => {
    if (job?.name === "sweep" || job?.name === "retention") logger.error({ job: job.name, err: err.message }, "enquiry maintenance job failed");
    if (job?.name === "erase-sheet-row" && job.attemptsMade >= (job.opts.attempts ?? DEFAULT_MAX_ATTEMPTS)) {
      logger.error({ enquiryId: (job.data as EraseJobData).enquiryId, err: err.message }, "could not clear an anonymised enquiry's Sheet row; clear it by hand");
    }
  });

  await enquiryQueue().upsertJobScheduler(SWEEP_SCHEDULER_ID, { every: SWEEP_EVERY_MS }, { name: "sweep", data: {}, opts: { attempts: 1 } });
  await enquiryQueue().upsertJobScheduler(RETENTION_SCHEDULER_ID, { every: DAY_MS }, { name: "retention", data: {}, opts: { attempts: 3 } });

  for (const [channel, adapter] of Object.entries(deliveryAdapters)) {
    const reason = await adapter.notReadyReason();
    if (reason) logger.warn({ channel, reason }, "enquiry channel not set up yet; its enquiries wait as PENDING");
    else logger.info({ channel }, "enquiry channel ready");
  }

  return {
    worker,
    stop: async () => {
      await worker.close();
    },
  };
}
