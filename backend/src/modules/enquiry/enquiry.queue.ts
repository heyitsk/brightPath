import { Queue } from "bullmq";
import { bullConnection } from "../../lib/redis";
import { queueWithin } from "../../lib/queue-within";

// Delivery of saved enquiries to Google Sheets and email (plan §5.4). The API only queues; the
// worker process sends (step 6b). One job per channel, so a failure in one never holds up the
// other. The job id is `<channel>-<enquiryId>` (BullMQ refuses `:` in ids), so queueing the same delivery twice is harmless.

export const ENQUIRY_QUEUE = "enquiry";
export type DeliveryChannelName = "GOOGLE_SHEET" | "EMAIL";
export type DeliverJobData = { enquiryId: string; channel: DeliveryChannelName };
/** Anonymising (6c): blank the student's row in the Sheet. */
export type EraseJobData = { enquiryId: string };

export const deliveryJobId = (enquiryId: string, channel: DeliveryChannelName) => `${channel}-${enquiryId}`;
export const eraseJobId = (enquiryId: string) => `erase-${enquiryId}`;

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

async function addErasures(enquiryIds: string[]) {
  await enquiryQueue().addBulk(enquiryIds.map((enquiryId) => ({ name: "erase-sheet-row", data: { enquiryId } satisfies EraseJobData, opts: { jobId: eraseJobId(enquiryId) } })));
}

/** Swappable so tests can simulate a Redis outage. */
export const enquiryQueueHooks = { add: addDeliveries, addErasures };

export { queueWithin } from "../../lib/queue-within";

/**
 * Queue the deliveries of a saved enquiry. Never throws: if Redis is down or slow the enquiry is
 * already safe in the database, its deliveries stay PENDING, and the sweep queues them later.
 */
export async function enqueueDeliveries(enquiryId: string, channels: DeliveryChannelName[]): Promise<boolean> {
  return queueWithin("enquiry delivery; it stays pending for the sweep", { enquiryId }, () => enquiryQueueHooks.add(enquiryId, channels));
}
