import { describe, expect, test } from "bun:test";
import { EnvError, parseEnv } from "../src/config/env";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5434/db",
  REDIS_URL: "redis://:p@localhost:6381",
};

describe("parseEnv", () => {
  test("applies defaults", () => {
    const env = parseEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe("development");
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:5173"]);
    expect(env.RATE_LIMIT_ENABLED).toBe(true);
  });

  test("reports every problem at once", () => {
    try {
      parseEnv({ PORT: "abc", NODE_ENV: "staging", REDIS_URL: "http://x" });
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(EnvError);
      const msg = (e as EnvError).problems.join("|");
      expect(msg).toContain("DATABASE_URL is required");
      expect(msg).toContain("PORT must be an integer");
      expect(msg).toContain("NODE_ENV must be one of");
      expect(msg).toContain("REDIS_URL must start with");
    }
  });

  test("splits comma separated CORS origins", () => {
    const env = parseEnv({ ...base, CORS_ORIGIN: "https://a.com, https://b.com" });
    expect(env.CORS_ORIGINS).toEqual(["https://a.com", "https://b.com"]);
  });

  describe("production guards", () => {
    const prod = {
      ...base,
      NODE_ENV: "production",
      CORS_ORIGIN: "https://admin.example.com",
      NEWS_CONTACT_EMAIL: "news@example.com",
      IP_HASH_SALT: "a".repeat(64),
      UNLOCK_TOKEN_SECRET: "b".repeat(64),
      PUBLIC_SITE_URL: "https://mbbspathfinder.com",
    };
    const problemsOf = (source: Record<string, string>) => {
      try {
        parseEnv(source);
        return "";
      } catch (e) {
        return (e as EnvError).problems.join("|");
      }
    };

    test("refuses the fake phone codes, whatever else is set", () => {
      expect(problemsOf({ ...prod, OTP_PROVIDER: "fake" })).toContain("OTP_PROVIDER must not be fake in production");
      expect(problemsOf({ ...prod, OTP_PROVIDER: "fake", MSG91_AUTH_KEY: "k", MSG91_WIDGET_ID: "t" })).toContain("OTP_PROVIDER must not be fake");
      expect(parseEnv({ ...prod, MSG91_AUTH_KEY: "k", MSG91_WIDGET_ID: "t" }).OTP_PROVIDER).toBe("msg91");
      expect(parseEnv({ ...base, OTP_PROVIDER: "fake" }).OTP_PROVIDER).toBe("fake");
    });

    test("a complete production env passes", () => {
      expect(parseEnv(prod).CORS_ORIGINS).toEqual(["https://admin.example.com"]);
    });

    test("refuses http or localhost CORS origins", () => {
      expect(problemsOf({ ...prod, CORS_ORIGIN: "http://admin.example.com" })).toContain("CORS_ORIGIN must list only https://");
      expect(problemsOf({ ...prod, CORS_ORIGIN: "https://admin.example.com,https://localhost:5173" })).toContain('got "https://localhost:5173"');
    });

    test("refuses the placeholder news contact email", () => {
      expect(problemsOf({ ...prod, NEWS_CONTACT_EMAIL: "" })).toContain("NEWS_CONTACT_EMAIL must be a real address");
    });

    test("refuses a missing IP hash salt (it used to fall back to an empty salt)", () => {
      const { IP_HASH_SALT: _omit, ...noSalt } = prod;
      expect(problemsOf(noSalt)).toContain("IP_HASH_SALT is required");
    });

    test("refuses a short IP hash salt", () => {
      expect(problemsOf({ ...prod, IP_HASH_SALT: "short" })).toContain("IP_HASH_SALT must be at least 32 characters");
    });

    test("refuses a missing or short unlock token secret", () => {
      expect(problemsOf({ ...prod, UNLOCK_TOKEN_SECRET: "" })).toContain("UNLOCK_TOKEN_SECRET is required");
      expect(problemsOf({ ...prod, UNLOCK_TOKEN_SECRET: "short" })).toContain("UNLOCK_TOKEN_SECRET must be at least 32 characters");
    });

    test("refuses a missing or local site address", () => {
      const { PUBLIC_SITE_URL: _omit, ...noSite } = prod;
      expect(problemsOf(noSite)).toContain("PUBLIC_SITE_URL must be the site's https:// address");
      expect(problemsOf({ ...prod, PUBLIC_SITE_URL: "http://mbbspathfinder.com" })).toContain("PUBLIC_SITE_URL must be");
    });

    test("the same values are fine outside production", () => {
      expect(() => parseEnv({ ...base, CORS_ORIGIN: "http://localhost:5173", IP_HASH_SALT: "short" })).not.toThrow();
    });
  });

  test("parses booleans strictly", () => {
    expect(parseEnv({ ...base, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
    expect(() => parseEnv({ ...base, TRUST_PROXY: "maybe" })).toThrow(EnvError);
  });

  describe("enquiry delivery settings", () => {
    const problemsOf = (source: Record<string, string>) => {
      try {
        parseEnv(source);
        return "";
      } catch (e) {
        return (e as EnvError).problems.join("|");
      }
    };
    const key = Buffer.from(JSON.stringify({ client_email: "sheets@p.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n" })).toString("base64");

    test("all optional; a trailing slash on the site address is removed", () => {
      const env = parseEnv({ ...base, PUBLIC_SITE_URL: "https://mbbspathfinder.com/" });
      expect(env.PUBLIC_SITE_URL).toBe("https://mbbspathfinder.com");
      expect(env.RESEND_API_KEY).toBeNull();
      expect(env.GOOGLE_SHEET_TAB).toBe("Enquiries");
    });
    test("Resend needs a sender in a valid form", () => {
      expect(problemsOf({ ...base, RESEND_API_KEY: "re_x" })).toContain("EMAIL_FROM is required");
      expect(problemsOf({ ...base, RESEND_API_KEY: "re_x", EMAIL_FROM: "not an address" })).toContain("EMAIL_FROM must be an address");
      expect(problemsOf({ ...base, RESEND_API_KEY: "re_x", EMAIL_FROM: "BrightPath <alerts@mbbspathfinder.com>" })).toBe("");
      expect(problemsOf({ ...base, RESEND_API_KEY: "re_x", EMAIL_FROM: "alerts@mbbspathfinder.com" })).toBe("");
    });
    test("the MSG91 key and widget id are optional but go together", () => {
      expect(parseEnv(base).MSG91_AUTH_KEY).toBeNull();
      expect(problemsOf({ ...base, MSG91_AUTH_KEY: "k" })).toContain("MSG91_AUTH_KEY and MSG91_WIDGET_ID must be set together");
      expect(problemsOf({ ...base, MSG91_WIDGET_ID: "t" })).toContain("must be set together");
      expect(problemsOf({ ...base, MSG91_AUTH_KEY: "k", MSG91_WIDGET_ID: "t" })).toBe("");
    });
    test("the Google key and Sheet id go together, and the key must be a real key file", () => {
      expect(problemsOf({ ...base, GOOGLE_SHEET_ID: "abc" })).toContain("must be set together");
      expect(problemsOf({ ...base, GOOGLE_SHEET_ID: "abc", GOOGLE_SERVICE_ACCOUNT_JSON_B64: Buffer.from("{}").toString("base64") })).toContain("needs client_email and private_key");
      expect(problemsOf({ ...base, GOOGLE_SHEET_ID: "abc", GOOGLE_SERVICE_ACCOUNT_JSON_B64: key })).toBe("");
    });
  });
});
