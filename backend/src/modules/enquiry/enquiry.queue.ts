import { Queue } from "bullmq";
import { bullConnection } from "../../lib/redis";
import { logger } from "../../lib/logger";

// Delivery of saved enquiries to Google Sheets and email (plan §5.4). The API only queues; the
// worker process sends (step 6b). One job per channel, so a failure in one never holds up the
// other. The job id is `<channel>-<enquiryId>` (BullMQ refuses `:` in ids), so queueing the same delivery twice is harmless.

export const ENQUIRY_QUEUE = "enquiry";
export type DeliveryChannelName = "GOOGLE_SHEET" | "EMAIL";
export type DeliverJobData = { enquiryId: string; channel: DeliveryChannelName };

/** Queueing must never hold up the student's answer: give up after this long (the 6b sweep sends it later). */
const ENQUEUE_TIMEOUT_MS = 2000;

export const deliveryJobId = (enquiryId: string, channel: DeliveryChannelName) => `${channel}-${enquiryId}`;

let queue: Queue | null = null;
export function enquiryQueue(): Queue {
  queue ??= new Queue(ENQUIRY_QUEUE, {
    connection: bullConnection,
    defaultJobOptions: {
      attempts: 8,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: { age: 86_400, count: 1000 },
      removeOnFail: { age: 30 * 86_400, count: 5000 },
    },
  });
  return queue;
}
export async function closeEnquiryQueue() {
  await queue?.close();
  queue = null;
}

async function addDeliveries(enquiryId: string, channels: DeliveryChannelName[]) {
  await enquiryQueue().addBulk(
    channels.map((channel) => ({ name: "deliver", data: { enquiryId, channel } satisfies DeliverJobData, opts: { jobId: deliveryJobId(enquiryId, channel) } })),
  );
}

/** Swappable so tests can simulate a Redis outage. */
export const enquiryQueueHooks = { add: addDeliveries };

/**
 * Queue the deliveries of a saved enquiry. Never throws: if Redis is down or slow the enquiry is
 * already safe in the database, its deliveries stay PENDING, and the sweep queues them later.
 */
export async function enqueueDeliveries(enquiryId: string, channels: DeliveryChannelName[]): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      enquiryQueueHooks.add(enquiryId, channels),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`queueing took longer than ${ENQUEUE_TIMEOUT_MS} ms`)), ENQUEUE_TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch (err) {
    logger.warn({ enquiryId, err: (err as Error).message }, "could not queue enquiry delivery; it stays pending for the sweep");
    return false;
  } finally {
    clearTimeout(timer);
  }
}
