import type { Worker } from "bullmq";
import { logger } from "./lib/logger";
import { prisma } from "./lib/prisma";
import { redis } from "./lib/redis";
import { env } from "./config/env";
import { closeEnquiryQueue } from "./modules/enquiry/enquiry.queue";
import { startEnquiryWorker } from "./modules/enquiry/enquiry.worker";
import { startNewsWorker } from "./modules/news/news.queue";

// Separate process from the API: `bun run worker` (or `bun run worker:dev`).
// Register each queue's worker here as the phase that needs it lands.
const workers: Worker[] = [];
const stoppers: Array<() => Promise<void>> = [];

// Phase 6: enquiry delivery to Google Sheets and email. Always on: an enquiry must never wait
// for a switch to be flipped.
const enquiries = await startEnquiryWorker();
workers.push(enquiries.worker);
stoppers.push(async () => {
  await enquiries.stop();
  await closeEnquiryQueue();
});

if (env.NEWS_SCHEDULER_ENABLED) {
  const news = startNewsWorker();
  workers.push(news.worker);
  stoppers.push(news.stop);
}

logger.info({ count: workers.length }, "worker process started");
if (workers.length === 0) {
  logger.info("no queues registered yet; idling");
  setInterval(() => {}, 1 << 30); // keep the process alive until real workers exist
}

async function shutdown(signal: string) {
  logger.info({ signal }, "shutting down workers");
  await Promise.allSettled(stoppers.map((stop) => stop()));
  await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
