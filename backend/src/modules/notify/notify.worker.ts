import { UnrecoverableError, Worker, type Job } from "bullmq";
import { logger } from "../../lib/logger";
import { prisma } from "../../lib/prisma";
import { bullConnection } from "../../lib/redis";
import { resendNotReadyReason, sendViaResend, type EmailMessage } from "../enquiry/delivery/resend";
import { PermanentDeliveryError } from "../enquiry/delivery/types";
import { newsStats } from "../news/news.service";
import { getSetting } from "../site/site.service";
import { digestEmail, sourceBrokenEmail, sourceRecoveredEmail } from "./notify.content";
import { NOTIFY_QUEUE, notifyQueue, type NotifyJobData, type SourceHealthJob } from "./notify.queue";

// Sends the news alert emails (Phase 6d). Nothing here can affect fetching: the fetcher only
// queues. With no Resend key or no addresses in `news.alertEmails`, jobs finish as "skipped"
// without retrying, so switching email on later does not send a backlog of old alerts.

const DIGEST_SCHEDULER_ID = "news-digest";
/** Every day at 9:00 India time. */
export const DIGEST_PATTERN = { pattern: "0 9 * * *", tz: "Asia/Kolkata" };

export type NotifyOutcome = { sent: true; id: string | null } | { skipped: string };

/** Swappable in tests. */
export const notifyMailer = { send: (msg: EmailMessage) => sendViaResend(msg) };

async function recipients(): Promise<string[]> {
  return (await getSetting<string[]>("news.alertEmails")) ?? [];
}

/** Why news emails cannot go out now, or null when they can. */
export async function newsEmailNotReadyReason(): Promise<string | null> {
  if ((await recipients()).length === 0) return "No addresses in the setting news.alertEmails.";
  return resendNotReadyReason();
}

async function send(msg: Omit<EmailMessage, "to" | "kind">): Promise<NotifyOutcome> {
  const reason = await newsEmailNotReadyReason();
  if (reason) return { skipped: reason };
  try {
    const { id } = await notifyMailer.send({ ...msg, to: await recipients(), kind: "news-alert" });
    return { sent: true, id };
  } catch (err) {
    if (err instanceof PermanentDeliveryError) throw new UnrecoverableError(err.message);
    throw err;
  }
}

export async function sendSourceHealthEmail(job: SourceHealthJob, jobId: string): Promise<NotifyOutcome> {
  const source = await prisma.newsSource.findUnique({ where: { id: job.sourceId }, select: { id: true, name: true, siteUrl: true, lastError: true, lastSuccessAt: true } });
  if (!source) return { skipped: "The source was deleted." };
  const at = new Date(job.at);
  const email = job.to === "BROKEN" ? sourceBrokenEmail(source, at) : sourceRecoveredEmail(source, at);
  return send({ ...email, idempotencyKey: `news-${jobId}` });
}

/** The daily summary. Nothing is sent when no notice waits and every active source is fine. */
export async function sendDailyDigest(now = new Date()): Promise<NotifyOutcome> {
  const stats = await newsStats(now);
  if (stats.pending.total === 0 && stats.attention.length === 0) return { skipped: "Nothing waiting and every source is fine." };
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now); // 2026-12-02
  return send({ ...digestEmail(stats, now), idempotencyKey: `news-digest-${day}` });
}

async function handleJob(job: Job<NotifyJobData>): Promise<NotifyOutcome> {
  if (job.name === "news-digest") return sendDailyDigest();
  if (job.name === "source-health") return sendSourceHealthEmail(job.data as SourceHealthJob, job.id ?? `${job.name}-${job.timestamp}`);
  throw new UnrecoverableError(`Unknown notify job ${job.name}`);
}

/** Called once by the worker process. */
export async function startNotifyWorker(): Promise<{ worker: Worker; stop: () => Promise<void> }> {
  const worker = new Worker<NotifyJobData>(NOTIFY_QUEUE, handleJob, { connection: bullConnection, concurrency: 2 });
  worker.on("completed", (job, result: NotifyOutcome) => {
    if ("skipped" in result) logger.info({ job: job.name, reason: result.skipped }, "news alert email not sent");
  });
  worker.on("failed", (job, err) => logger.error({ job: job?.name, attempt: job?.attemptsMade, err: err.message }, "news alert email failed"));

  await notifyQueue().upsertJobScheduler(DIGEST_SCHEDULER_ID, DIGEST_PATTERN, { name: "news-digest", data: {}, opts: { attempts: 3 } });

  const reason = await newsEmailNotReadyReason();
  if (reason) logger.warn({ reason }, "news alert emails are off");
  else logger.info("news alert emails ready");

  return { worker, stop: () => worker.close() };
}
