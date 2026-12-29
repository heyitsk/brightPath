import { randomUUID } from "node:crypto";
import { AppError } from "../../../lib/errors";
import { logger } from "../../../lib/logger";
import { redis } from "../../../lib/redis";
import { PHONE_PROOF_TTL_SEC } from "./phone-proof";
import { OTP_EXPIRY_MIN } from "./types";

// The counters behind phone codes, kept in Redis. Every step is one Lua script, so two requests at
// the same moment cannot both slip under a limit. Unlike plugins/rate-limit.ts these fail CLOSED:
// each SMS costs money, so when Redis does not answer nothing is sent.

/** A new code for the same number only after this long. */
export const COOLDOWN_SEC = 60;
export const PER_PHONE_PER_HOUR = 4;
export const PER_PHONE_PER_DAY = 6;
// Generous, because phone networks and coaching centres put many students behind one address.
export const PER_IP_PER_HOUR = 10;
export const PER_IP_PER_DAY = 30;
/** Wrong guesses allowed for one code. */
export const MAX_TRIES = 5;

const TIMEOUT_MS = 2000;
const HOUR = 3600;
const DAY = 86_400;
const LOCK_MS = 20_000; // longer than the provider's timeout
const LOCK_WAIT_MS = 12_000;

/** The one way to Redis from here. Swappable in tests. */
export const otpRedis = {
  eval: (script: string, keys: string[], args: Array<string | number>): Promise<unknown> => redis.eval(script, keys.length, ...keys, ...args),
};

export const unavailable = () =>
  new AppError(503, "SERVICE_UNAVAILABLE", "Phone codes are not working right now. Please try again shortly, or call us.", undefined, { "retry-after": "60" });

async function run<T>(script: string, keys: string[], args: Array<string | number> = []): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return (await Promise.race([
      otpRedis.eval(script, keys, args),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
      }),
    ])) as T;
  } catch (err) {
    logger.error({ err: (err as Error).message }, "phone codes: Redis did not answer");
    throw unavailable();
  } finally {
    clearTimeout(timer);
  }
}

const RESERVE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return {'cooldown', redis.call('TTL', KEYS[1])} end
for i = 2, #KEYS do
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[i * 2 - 2]) then return {ARGV[1 + (#KEYS - 1) * 2 + (i - 1)], redis.call('TTL', KEYS[i])} end
end
for i = 2, #KEYS do
  if redis.call('INCR', KEYS[i]) == 1 then redis.call('EXPIRE', KEYS[i], ARGV[i * 2 - 1]) end
end
redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
return {'ok', tonumber(ARGV[1])}`;

export type SendLimit = "phone" | "ip" | "site";
export interface Reservation {
  result: "ok" | "cooldown" | SendLimit;
  /** Seconds until it is worth asking again. */
  waitSec: number;
}

const sendKeys = (phone: string, ip: string) => ({
  cooldown: `otp:wait:${phone}`,
  phone: [`otp:n:p:h:${phone}`, `otp:n:p:d:${phone}`],
  site: "otp:n:all:d",
  ip: [`otp:n:i:h:${ip}`, `otp:n:i:d:${ip}`],
});

/** Counts one SMS against every limit, or says which limit is in the way (and counts nothing). */
export async function reserveSend(phone: string, ip: string, siteDailyLimit: number): Promise<Reservation> {
  const k = sendKeys(phone, ip);
  const [result, waitSec] = await run<[Reservation["result"], number]>(
    RESERVE,
    [k.cooldown, ...k.phone, ...k.ip, k.site],
    [COOLDOWN_SEC, PER_PHONE_PER_HOUR, HOUR, PER_PHONE_PER_DAY, DAY, PER_IP_PER_HOUR, HOUR, PER_IP_PER_DAY, DAY, siteDailyLimit, DAY, "phone", "phone", "ip", "ip", "site"],
  );
  return { result, waitSec: Math.max(1, waitSec) };
}

/** We cannot tell whether the SMS went out, and have no reference to check its code with. It stays counted, but the student may ask again at once. */
export async function endWait(phone: string): Promise<void> {
  await run(`redis.call('DEL', KEYS[1]) return 1`, [sendKeys(phone, "").cooldown]);
}

/** The provider refused, so no SMS went out: give the count back. The visitor's own count stays, so this cannot be used to call the provider without end. */
export async function refundSend(phone: string): Promise<void> {
  const k = sendKeys(phone, "");
  await run(`redis.call('DEL', KEYS[1]) for i = 2, #KEYS do if tonumber(redis.call('GET', KEYS[i]) or '0') > 0 then redis.call('DECR', KEYS[i]) end end return 1`, [k.cooldown, ...k.phone, k.site]);
}

const triesKey = (phone: string) => `otp:tries:${phone}`;
/** The provider's reference of the newest code sent to this number. A code is only ever checked against it. */
const refKey = (phone: string) => `otp:ref:${phone}`;
const doneKey = (phone: string) => `otp:done:${phone}`;

/** A code is on its way: allow guesses at it, from zero. */
export async function openCode(phone: string, ref: string): Promise<void> {
  await run(`redis.call('SET', KEYS[1], '0', 'EX', ARGV[1]) redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[1]) redis.call('DEL', KEYS[3]) return 1`, [triesKey(phone), refKey(phone), doneKey(phone)], [OTP_EXPIRY_MIN * 60, ref]);
}

/** Counts one guess BEFORE it is checked. `tries` null = no code is waiting. `done` = the code already confirmed, if any. */
export async function countTry(phone: string): Promise<{ tries: number | null; ref: string | null; done: string | null }> {
  const [tries, ref, done] = await run<[number, string, string]>(
    `if redis.call('EXISTS', KEYS[1]) == 0 then return {-1, '', ''} end return {redis.call('INCR', KEYS[1]), redis.call('GET', KEYS[2]) or '', redis.call('GET', KEYS[3]) or ''}`,
    [triesKey(phone), refKey(phone), doneKey(phone)],
  );
  return { tries: tries < 0 ? null : tries, ref: ref || null, done: done || null };
}

/** Remembers which code was right (as a keyed hash), so the same code sent again after a lost answer still works. */
export async function markDone(phone: string, code: string): Promise<void> {
  await run(`redis.call('SET', KEYS[1], '0', 'EX', ARGV[1]) redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[1]) return 1`, [triesKey(phone), doneKey(phone)], [PHONE_PROOF_TTL_SEC, code]);
}

/** One check at a time per number: the second of two clicks waits, then finds the first one's result. */
export async function withPhoneLock<T>(phone: string, work: () => Promise<T>): Promise<T> {
  const key = `otp:lock:${phone}`;
  const mine = randomUUID();
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (!(await run(`return redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) and 1 or 0`, [key], [mine, LOCK_MS]))) {
    if (Date.now() > deadline) throw unavailable();
    await Bun.sleep(200);
  }
  try {
    return await work();
  } finally {
    await run(`if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]) end return 1`, [key], [mine]).catch(() => {}); // it runs out by itself
  }
}
