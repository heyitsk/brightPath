// Typed, validated environment. Every problem is collected and reported together so a
// misconfigured deploy fails once, loudly, at startup instead of at the first request.
// Bun loads backend/.env (and .env.test when NODE_ENV=test) automatically.

type Source = Record<string, string | undefined>;

export class EnvError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment:\n  - ${problems.join("\n  - ")}\n(see backend/.env.example)`);
    this.name = "EnvError";
  }
}

export function parseEnv(source: Source) {
  const problems: string[] = [];

  const str = (name: string, fallback?: string): string => {
    const value = source[name]?.trim();
    if (value) return value;
    if (fallback !== undefined) return fallback;
    problems.push(`${name} is required`);
    return "";
  };

  const int = (name: string, fallback: number, min = 0): number => {
    const raw = source[name]?.trim();
    if (!raw) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min) {
      problems.push(`${name} must be an integer >= ${min} (got "${raw}")`);
      return fallback;
    }
    return value;
  };

  const bool = (name: string, fallback: boolean): boolean => {
    const raw = source[name]?.trim().toLowerCase();
    if (!raw) return fallback;
    if (["true", "1", "yes"].includes(raw)) return true;
    if (["false", "0", "no"].includes(raw)) return false;
    problems.push(`${name} must be true or false (got "${raw}")`);
    return fallback;
  };

  const oneOf = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
    const raw = source[name]?.trim();
    if (!raw) return fallback;
    if ((allowed as readonly string[]).includes(raw)) return raw as T;
    problems.push(`${name} must be one of ${allowed.join(", ")} (got "${raw}")`);
    return fallback;
  };

  const optional = (name: string): string | null => source[name]?.trim() || null;

  const url = (name: string, protocols: string[], fallback?: string): string => {
    const value = str(name, fallback);
    if (!value) return value;
    try {
      const parsed = new URL(value);
      if (!protocols.includes(parsed.protocol)) {
        problems.push(`${name} must start with ${protocols.join(" or ")}`);
      }
    } catch {
      problems.push(`${name} is not a valid URL`);
    }
    return value;
  };

  const NODE_ENV = oneOf("NODE_ENV", ["development", "test", "production"], "development");

  const env = {
    NODE_ENV,
    PORT: int("PORT", 4000, 1),
    LOG_LEVEL: oneOf("LOG_LEVEL", ["fatal", "error", "warn", "info", "debug", "trace", "silent"], "info"),
    /** Comma-separated list of allowed browser origins. */
    CORS_ORIGINS: str("CORS_ORIGIN", "http://localhost:5173")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
    DATABASE_URL: url("DATABASE_URL", ["postgresql:", "postgres:"]),
    REDIS_URL: url("REDIS_URL", ["redis:", "rediss:"]),
    /** Trust X-Forwarded-For for the client IP. Only enable behind a proxy you control. */
    TRUST_PROXY: bool("TRUST_PROXY", false),
    RATE_LIMIT_ENABLED: bool("RATE_LIMIT_ENABLED", true),
    /** Default per-IP request budget per minute for public routes. */
    RATE_LIMIT_DEFAULT_PER_MIN: int("RATE_LIMIT_DEFAULT_PER_MIN", 300, 1),
    /** Maximum request body size in bytes (imports override this per route in Phase 4). */
    MAX_BODY_BYTES: int("MAX_BODY_BYTES", 1_048_576, 1024),
    /** Staff session lifetime in days (absolute, not sliding). */
    SESSION_TTL_DAYS: int("SESSION_TTL_DAYS", 7, 1),
    /** Salt for hashing client IPs before they are stored. Must be set in production. */
    IP_HASH_SALT: str("IP_HASH_SALT", NODE_ENV === "production" ? undefined : "dev-only-ip-salt"),
    /** Signs the Finder unlock token an enquiry returns (D-013). Must be set in production. */
    UNLOCK_TOKEN_SECRET: str("UNLOCK_TOKEN_SECRET", NODE_ENV === "production" ? undefined : "dev-only-unlock-token-secret"),
    /** The website's address, for links in emails (e.g. the admin link in an enquiry alert). */
    PUBLIC_SITE_URL: url("PUBLIC_SITE_URL", ["http:", "https:"], "http://localhost:5173").replace(/\/+$/, ""),
    // ---- enquiry delivery (Phase 6b). All optional: a channel without them is "not set up yet"
    // and its enquiries wait as PENDING until it is.
    /** Resend API key for counsellor alert emails. */
    RESEND_API_KEY: optional("RESEND_API_KEY"),
    /** Sender, e.g. `BrightPath <alerts@mbbspathfinder.com>`, on a domain verified in Resend. */
    EMAIL_FROM: optional("EMAIL_FROM"),
    /** The Google service account's JSON key file, base64-encoded (one line). */
    GOOGLE_SERVICE_ACCOUNT_JSON_B64: optional("GOOGLE_SERVICE_ACCOUNT_JSON_B64"),
    /** The enquiry Sheet's id (the long part of its address between /d/ and /edit). */
    GOOGLE_SHEET_ID: optional("GOOGLE_SHEET_ID"),
    /** The tab inside the Sheet that receives one row per enquiry. */
    GOOGLE_SHEET_TAB: str("GOOGLE_SHEET_TAB", "Enquiries"),
    // ---- phone codes for the College Finder (D-300). Optional: without them the switch cannot be turned on.
    /** MSG91 auth key (secret, server only). Set together with the widget id. */
    MSG91_AUTH_KEY: optional("MSG91_AUTH_KEY"),
    /** The id of the OTP Widget in MSG91. Its required settings are in the runbook, section 8. */
    MSG91_WIDGET_ID: optional("MSG91_WIDGET_ID"),
    /** `fake` sends nothing and accepts the code 123456. For tests and local development only. */
    OTP_PROVIDER: oneOf("OTP_PROVIDER", ["msg91", "fake"], "msg91"),
    /** News tool (plan §15): the worker schedules fetches only while this is on. */
    NEWS_SCHEDULER_ENABLED: bool("NEWS_SCHEDULER_ENABLED", NODE_ENV !== "test"),
    /** Sent to government sites so their administrators can see who is reading and reach us. */
    NEWS_CONTACT_EMAIL: str("NEWS_CONTACT_EMAIL", "news-bot@brightpath.invalid"),
    /** Minimum gap between two requests to the same host. */
    NEWS_MIN_HOST_DELAY_MS: int("NEWS_MIN_HOST_DELAY_MS", NODE_ENV === "test" ? 0 : 5000, 0),
    /** Give up on a page after this long. */
    NEWS_FETCH_TIMEOUT_MS: int("NEWS_FETCH_TIMEOUT_MS", 20_000, 1000),
  };

  // Production guards: catch dev values that would otherwise boot fine and fail quietly later.
  if (NODE_ENV === "production") {
    for (const origin of env.CORS_ORIGINS) {
      if (!origin.startsWith("https://") || /localhost|127\.0\.0\.1/.test(origin)) {
        problems.push(`CORS_ORIGIN must list only https:// addresses that are not localhost in production (got "${origin}")`);
      }
    }
    if (env.OTP_PROVIDER === "fake") {
      problems.push("OTP_PROVIDER must not be fake in production (anyone could unlock with the test code)");
    }
    if (env.NEWS_CONTACT_EMAIL.endsWith(".invalid")) {
      problems.push("NEWS_CONTACT_EMAIL must be a real address in production (government sites see it)");
    }
    if (env.IP_HASH_SALT && env.IP_HASH_SALT.length < 32) {
      problems.push("IP_HASH_SALT must be at least 32 characters in production (use `openssl rand -hex 32`)");
    }
    if (!env.PUBLIC_SITE_URL.startsWith("https://") || /localhost|127\.0\.0\.1/.test(env.PUBLIC_SITE_URL)) {
      problems.push(`PUBLIC_SITE_URL must be the site's https:// address in production (got "${env.PUBLIC_SITE_URL}")`);
    }
    if (env.UNLOCK_TOKEN_SECRET && env.UNLOCK_TOKEN_SECRET.length < 32) {
      problems.push("UNLOCK_TOKEN_SECRET must be at least 32 characters in production (use `openssl rand -hex 32`)");
    }
  }

  // Delivery settings: half-filled is a mistake, so say so at startup instead of at the first enquiry.
  if (env.RESEND_API_KEY && !env.EMAIL_FROM) problems.push("EMAIL_FROM is required when RESEND_API_KEY is set");
  if (env.EMAIL_FROM && !/^([^<>]*<)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>?$/.test(env.EMAIL_FROM)) {
    problems.push(`EMAIL_FROM must be an address such as "BrightPath <alerts@example.com>" (got "${env.EMAIL_FROM}")`);
  }
  if (Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON_B64) !== Boolean(env.GOOGLE_SHEET_ID)) {
    problems.push("GOOGLE_SERVICE_ACCOUNT_JSON_B64 and GOOGLE_SHEET_ID must be set together");
  }
  if (Boolean(env.MSG91_AUTH_KEY) !== Boolean(env.MSG91_WIDGET_ID)) {
    problems.push("MSG91_AUTH_KEY and MSG91_WIDGET_ID must be set together");
  }
  if (env.GOOGLE_SERVICE_ACCOUNT_JSON_B64) {
    try {
      const key = JSON.parse(Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_JSON_B64, "base64").toString("utf8")) as Record<string, unknown>;
      if (typeof key.client_email !== "string" || typeof key.private_key !== "string") throw new Error("missing fields");
    } catch {
      problems.push("GOOGLE_SERVICE_ACCOUNT_JSON_B64 must be the service account's JSON key, base64-encoded (it needs client_email and private_key)");
    }
  }

  if (problems.length > 0) throw new EnvError(problems);
  return env;
}

export type Env = ReturnType<typeof parseEnv>;

export const env: Env = parseEnv(process.env);

export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";
