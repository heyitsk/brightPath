import { describe, expect, test } from "bun:test";
import { appearedWarning, parseCategory, parseQuota, parseRound, quotaBodyCheck, rangeProblems, roundDropWarning } from "../src/modules/counselling/closing-rank.rules";

describe("parseCategory", () => {
  test.each([
    ["General", "GENERAL", "General", false],
    ["GEN", "GENERAL", "GEN", false],
    ["UR", "GENERAL", "UR", false],
    ["OPEN", "GENERAL", "OPEN", false],
    ["GM", "GENERAL", "GM", false],
    ["EWS", "EWS", "EWS", false],
    ["OBC-NCL", "OBC", "OBC-NCL", false],
    ["obc ncl", "OBC", "obc ncl", false],
    ["BC", "OBC", "BC", false],
    ["SC", "SC", "SC", false],
    ["ST", "ST", "ST", false],
    ["SC-PwD", "SC", "SC", true],
    ["OBC PH", "OBC", "OBC", true],
    ["UR (PwD)", "GENERAL", "UR", true],
    ["  EWS  PwD ", "EWS", "EWS", true],
    ["MBC/DNC", null, "MBC/DNC", false],
    ["2A", null, "2A", false],
    ["BCM", null, "BCM", false],
    ["Open to all", "OPEN", "Open to all", false],
    ["All categories", "OPEN", "All categories", false],
    ["(not given)", "OPEN", "(not given)", false],
  ] as const)("%p -> %p", (raw, category, label, pwd) => {
    expect(parseCategory(raw)).toEqual({ category, label, pwd });
  });

  test("no category means the seat is open to all students (D-269)", () => {
    expect(parseCategory("")).toEqual({ category: "OPEN", label: "Open to all", pwd: false });
    expect(parseCategory("   ")).toEqual({ category: "OPEN", label: "Open to all", pwd: false });
  });

  test("a bare PwD is a label, not an empty category", () => {
    expect(parseCategory("PwD")).toEqual({ category: null, label: "PwD", pwd: false });
  });
});

describe("parseQuota", () => {
  test.each([
    ["AIQ", "ALL_INDIA", null],
    ["All India", "ALL_INDIA", null],
    ["15%", "ALL_INDIA", null],
    ["ALL_INDIA", "ALL_INDIA", null],
    ["State", "STATE", null],
    ["85% State", "STATE", null],
    ["Management", "MANAGEMENT", null],
    ["MQ", "MANAGEMENT", null],
    ["NRI", "NRI", null],
    ["Deemed", "DEEMED", null],
    ["AIIMS", "CENTRAL_INSTITUTE", "AIIMS"],
    ["JIPMER", "CENTRAL_INSTITUTE", "JIPMER"],
    ["Delhi University", "CENTRAL_INSTITUTE", "Delhi University"],
    ["ESIC", "ESIC", null],
    ["IP Quota", "ESIC", null],
    ["Muslim Minority", "OTHER", "Muslim Minority"],
  ] as const)("%p -> %p", (raw, quota, label) => {
    expect(parseQuota(raw)).toEqual({ quota, label });
  });
});

describe("parseRound", () => {
  test.each([
    ["1", "ROUND_1"], ["R1", "ROUND_1"], ["Round 1", "ROUND_1"], ["round-2", "ROUND_2"], ["2nd", "ROUND_2"], ["Third round", "ROUND_3"], ["3", "ROUND_3"],
    ["Mop-up", "MOP_UP"], ["mop up round", "MOP_UP"], ["MOP_UP", "MOP_UP"], ["Stray", "STRAY"], ["Stray vacancy", "STRAY"],
    ["Special stray", "SPECIAL_STRAY"], ["Special Stray Vacancy Round", "SPECIAL_STRAY"], ["SPECIAL_STRAY", "SPECIAL_STRAY"],
    ["4", null], ["final", null], ["", null],
  ] as const)("%p -> %p", (raw, round) => {
    expect(parseRound(raw)).toBe(round);
  });
});

describe("checks", () => {
  test("state quota from MCC is an error; AIQ from a state body is a warning", () => {
    expect(quotaBodyCheck("STATE", "CENTRAL", "MCC").error).toContain("central counselling body");
    expect(quotaBodyCheck("ALL_INDIA", "STATE", "UP DGME").warning).toContain("usually allotted by MCC");
    expect(quotaBodyCheck("STATE", "STATE", "UP DGME")).toEqual({});
    expect(quotaBodyCheck("ALL_INDIA", "CENTRAL", "MCC")).toEqual({});
  });

  test("ranges", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(rangeProblems({ year: 2025, closingRank: 1 }, now)).toEqual([]);
    const paths = rangeProblems({ year: 2014, closingRank: 0, closingScore: 721, stateRank: 0, seats: -1 }, now).map((p) => p.path);
    expect(paths).toEqual(["year", "closingRank", "closingScore", "stateRank", "seats"]);
    expect(rangeProblems({ year: 2027, closingRank: 5 }, now)).toEqual([]);
    expect(rangeProblems({ year: 2028, closingRank: 5 }, now).map((p) => p.path)).toEqual(["year"]);
  });

  test("a rank above the candidates who appeared is flagged", () => {
    expect(appearedWarning(2_300_000, 2024, 2_333_000)).toBeNull();
    expect(appearedWarning(2_400_000, 2024, 2_333_000)).toContain("higher than the");
    expect(appearedWarning(9_999_999, 2030, null)).toBeNull();
  });

  test("a later round much lower than an earlier one is flagged, either direction", () => {
    expect(roundDropWarning({ round: "ROUND_2", closingRank: 4000 }, [{ round: "ROUND_1", closingRank: 10_000 }])).toContain("much lower");
    expect(roundDropWarning({ round: "ROUND_1", closingRank: 10_000 }, [{ round: "ROUND_2", closingRank: 4000 }])).toContain("much lower");
    expect(roundDropWarning({ round: "ROUND_2", closingRank: 12_000 }, [{ round: "ROUND_1", closingRank: 10_000 }])).toBeNull();
    expect(roundDropWarning({ round: "ROUND_2", closingRank: 8000 }, [{ round: "ROUND_1", closingRank: 10_000 }])).toBeNull();
  });
});
