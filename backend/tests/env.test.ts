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
    };
    const problemsOf = (source: Record<string, string>) => {
      try {
        parseEnv(source);
        return "";
      } catch (e) {
        return (e as EnvError).problems.join("|");
      }
    };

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

    test("the same values are fine outside production", () => {
      expect(() => parseEnv({ ...base, CORS_ORIGIN: "http://localhost:5173", IP_HASH_SALT: "short" })).not.toThrow();
    });
  });

  test("parses booleans strictly", () => {
    expect(parseEnv({ ...base, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
    expect(() => parseEnv({ ...base, TRUST_PROXY: "maybe" })).toThrow(EnvError);
  });
});
