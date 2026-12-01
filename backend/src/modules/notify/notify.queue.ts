import { Queue } from "bullmq";
import { queueWithin } from "../../lib/queue-within";
import { bullConnection } from "../../lib/redis";

// Staff alert emails (Phase 6d, closes D-171). Their own queue, so a Resend outage or a slow send
// can never hold up or fail a news fetch: the fetcher only drops a small job here and moves on.

export const NOTIFY_QUEUE = "notify";

export type SourceHealthJob = { sourceId: string; to: "BROKEN" | "OK"; at: string };
export type NotifyJobData = SourceHealthJob | Record<string, never>;

let queue: Queue | null = null;
export function notifyQueue(): Queue {
  queue ??= new Queue(NOTIFY_QUEUE, {
    connection: bullConnection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 60_000 }, // about 30 minutes in all
      removeOnComplete: { age: 7 * 86_400, count: 500 },
      removeOnFail: { age: 30 * 86_400, count: 500 },
    },
  });
  return queue;
}
export async function closeNotifyQueue() {
  await queue?.close();
  queue = null;
}

/** Swappable so tests can see what was queued, or simulate Redis being down. */
export const notifyHooks = {
  add: async (data: SourceHealthJob) => {
    // One job per change: the id carries the time, so broken → fixed → broken again sends each one.
    await notifyQueue().add("source-health", data, { jobId: `source-health-${data.sourceId}-${data.to}-${Date.parse(data.at)}` });
  },
};

/** Called by the fetcher when a source turns BROKEN, or comes back to OK from BROKEN. Never throws. */
export async function notifySourceHealth(sourceId: string, to: "BROKEN" | "OK", at = new Date()): Promise<boolean> {
  return queueWithin("news source alert email", { sourceId, to }, () => notifyHooks.add({ sourceId, to, at: at.toISOString() }));
}
