import { logger } from "./logger";

/** A queue call from a request or a fetch must never hold it up: give up after this long. */
export const ENQUEUE_TIMEOUT_MS = 2000;

/** Runs a queue call, giving up after ENQUEUE_TIMEOUT_MS. True when it went through; never throws. */
export async function queueWithin(what: string, ids: Record<string, unknown>, run: () => Promise<unknown>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      run(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`queueing took longer than ${ENQUEUE_TIMEOUT_MS} ms`)), ENQUEUE_TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch (err) {
    logger.warn({ ...ids, err: (err as Error).message }, `could not queue ${what}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}
