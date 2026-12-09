import { describe, expect, test } from "bun:test";
import { fitOf, seatRoute, usableCategories } from "../src/modules/finder/finder.service";
import { parseQuery, type ParseDict } from "../src/modules/finder/query-parser";

describe("fitOf (lower rank = better; range from = best, to = worst)", () => {
  const r = { from: 1000, to: 1200 };
  test.each([
    [5000, "LIKELY"],
    [1200, "LIKELY"], // the worst likely rank exactly got in
    [1199, "CLOSE"],
    [1000, "CLOSE"],
    [999, "STRETCH"],
    [870, "STRETCH"], // 1000 <= 870 * 1.15 = 1000.5
    [869, null], // 869 * 1.15 = 999.35 < 1000
  ] as const)("closing %p -> %p", (closing, fit) => {
    expect(fitOf(closing, r, 15)).toBe(fit);
  });

  test("a stretch of 0% shows no stretches", () => {
    expect(fitOf(999, r, 0)).toBeNull();
  });
});

describe("usableCategories", () => {
  test("own category, General and Open to all", () => {
    expect(usableCategories("OBC")).toEqual(["OBC", "GENERAL", "OPEN"]);
    expect(usableCategories("GENERAL")).toEqual(["GENERAL", "OPEN"]);
  });
});

describe("seatRoute (D-277, D-278)", () => {
  const up = "state-up";
  const open = new Set(["UP"]);
  const row = (quota: string, collegeStateId: string | null, code: string | null, own: "GOVERNMENT" | "PRIVATE" | "DEEMED" | "TRUST" | null) =>
    ({ quota, collegeStateId, collegeStateCode: code, collegeOwnership: own });
  test("national quotas: everyone", () => {
    for (const q of ["ALL_INDIA", "DEEMED", "CENTRAL_INSTITUTE"]) expect(seatRoute(row(q, up, "UP", "GOVERNMENT"), "state-br", open)).toBe("NATIONAL");
  });
  test("state quota: home state only, except private colleges of a listed state", () => {
    expect(seatRoute(row("STATE", up, "UP", "GOVERNMENT"), up, open)).toBe("HOME_STATE");
    expect(seatRoute(row("STATE", up, "UP", "GOVERNMENT"), "state-br", open)).toBeNull();
    expect(seatRoute(row("STATE", up, "UP", "PRIVATE"), "state-br", open)).toBe("OPEN_STATE");
    expect(seatRoute(row("STATE", up, "UP", "PRIVATE"), "state-br", new Set())).toBeNull();
    expect(seatRoute(row("STATE", "state-mh", "MH", "PRIVATE"), "state-br", open)).toBeNull();
  });
  test("management, NRI, ESIC and minority (OTHER) seats are never matched", () => {
    for (const q of ["MANAGEMENT", "NRI", "ESIC", "OTHER"]) expect(seatRoute(row(q, up, "UP", "PRIVATE"), up, open)).toBeNull();
  });
});

describe("parseQuery", () => {
  const dict: ParseDict = {
    states: [
      { slug: "uttar-pradesh", name: "Uttar Pradesh", aliases: ["up"] },
      { slug: "karnataka", name: "Karnataka", aliases: [] },
      { slug: "west-bengal", name: "West Bengal", aliases: ["wb", "bengal"] },
      { slug: "tamil-nadu", name: "Tamil Nadu", aliases: ["tn", "tamilnadu"] },
      { slug: "delhi", name: "Delhi", aliases: ["new delhi", "ncr"] },
    ],
    countries: [
      { slug: "nepal", name: "Nepal", aliases: [], nearIndia: true },
      { slug: "kyrgyzstan", name: "Kyrgyzstan", aliases: ["kyrgyz"], nearIndia: false },
    ],
  };
  const p = (q: string) => parseQuery(q, dict);

  test.each([
    ["under 35 lakh", 3_500_000],
    ["below 50L", 5_000_000],
    ["upto 1.2 cr", 12_000_000],
    ["up to 1 crore", 10_000_000],
    ["₹35,00,000", 3_500_000],
    ["budget 40 lakhs", 4_000_000],
    ["within 90 lacs", 9_000_000],
    ["under 40", 4_000_000],
    ["max 800k", 800_000],
  ] as const)("budget %p -> %p", (q, inr) => {
    expect(p(q).filters.budgetInr).toBe(inr);
  });

  test("the PDF example: MBBS under 35 lakh, near India", () => {
    const r = p("MBBS under 35 lakh, near India");
    expect(r.filters).toEqual({ budgetInr: 3_500_000, nearIndia: true, scope: "ABROAD" });
    expect(r.interpretedAs.map((c) => c.type)).toEqual(["BUDGET", "NEAR_INDIA"]);
    expect(r.words).toEqual([]);
  });

  test("ownership, state alias and budget together; 'up to' is a budget, not Uttar Pradesh", () => {
    const r = p("private colleges in UP up to 80 lakh");
    expect(r.filters).toMatchObject({ ownership: ["PRIVATE"], stateSlugs: ["uttar-pradesh"], budgetInr: 8_000_000, scope: "INDIA" });
    expect(p("govt mbbs up to 10 lakh").filters.stateSlugs).toBeUndefined();
  });

  test("longest place name wins; several states", () => {
    expect(p("west bengal and tamil nadu deemed").filters).toMatchObject({ stateSlugs: ["west-bengal", "tamil-nadu"], ownership: ["DEEMED"] });
  });

  test("short aliases only as whole words", () => {
    expect(p("tnt college").filters.stateSlugs).toBeUndefined();
    expect(p("upgrade").filters.stateSlugs).toBeUndefined();
  });

  test("abroad words and countries", () => {
    expect(p("kyrgyz english medium 6 years cheapest").filters).toEqual({ countrySlugs: ["kyrgyzstan"], scope: "ABROAD", teachingLanguage: "ENGLISH", courseYears: 6, sort: "fee_asc" });
    expect(p("study abroad").filters.scope).toBe("ABROAD");
  });

  test("leftover words go to the name/city search; stop words and a bare number do not", () => {
    const r = p("best medical college in Manipal 2026");
    expect(r.words).toEqual(["manipal"]);
    expect(r.unparsed).toEqual(["2026"]);
    expect(r.interpretedAs.at(-1)).toMatchObject({ type: "WORDS", value: "manipal" });
  });

  test("government and deemed both", () => {
    expect(p("government or deemed in karnataka").filters.ownership).toEqual(["GOVERNMENT", "DEEMED"]);
  });

  test("empty and long input", () => {
    expect(p("")).toEqual({ filters: {}, words: [], interpretedAs: [], unparsed: [] });
    expect(() => p("x".repeat(5000))).not.toThrow();
  });
});
