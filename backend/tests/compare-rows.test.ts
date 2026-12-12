import { describe, expect, test } from "bun:test";
import { buildRows, differs, monthsText } from "../src/modules/compare/compare-rows";
import { parseSlugs } from "../src/modules/compare/compare.service";

describe("differs", () => {
  test("equal values do not differ", () => {
    expect(differs([5, 5])).toBe(false);
    expect(differs(["LISTED", "LISTED", "LISTED"])).toBe(false);
    expect(differs([true, true])).toBe(false);
  });
  test("different values differ", () => {
    expect(differs([5, 6])).toBe(true);
    expect(differs(["A", "A", "B"])).toBe(true);
    expect(differs([true, false])).toBe(true);
  });
  test("a value next to 'not recorded' differs, because we cannot say they are the same", () => {
    expect(differs([null, 100])).toBe(true);
    expect(differs([100, null, 100])).toBe(true);
  });
  test("all missing, or a single value, is nothing to highlight", () => {
    expect(differs([null, null])).toBe(false);
    expect(differs([7])).toBe(false);
    expect(differs([])).toBe(false);
  });
  test("zero is a value, not 'missing' (a confirmed 0-year service bond differs from an unrecorded one)", () => {
    expect(differs([0, null])).toBe(true);
    expect(differs([0, 0])).toBe(false);
  });
});

describe("monthsText", () => {
  test("sorted, no repeats, names", () => expect(monthsText([9, 2, 9])).toBe("Feb, Sep"));
  test("nothing recorded, or out-of-range months, gives null", () => {
    expect(monthsText([])).toBeNull();
    expect(monthsText([0, 13])).toBeNull();
  });
});

describe("buildRows", () => {
  const india = (facts: Record<string, any>) => ({ kind: "INDIA" as const, facts });
  const abroad = (facts: Record<string, any>) => ({ kind: "ABROAD" as const, facts });
  const row = (rows: ReturnType<typeof buildRows>, key: string) => rows.find((r) => r.key === key);

  test("two Indian colleges: no abroad-only rows, India rows present, values in the given order", () => {
    const rows = buildRows([india({ mbbsSeats: 150, ownership: "PRIVATE" }), india({ mbbsSeats: 100, ownership: "PRIVATE" })]);
    const keys = rows.map((r) => r.key);
    expect(keys).toContain("mbbsSeats");
    expect(keys).not.toContain("teachingLanguage");
    expect(keys).not.toContain("flightFromDelhi");
    expect(row(rows, "mbbsSeats")).toMatchObject({ values: [150, 100], differs: true, appliesTo: "INDIA" });
    expect(row(rows, "ownership")).toMatchObject({ values: ["PRIVATE", "PRIVATE"], differs: false });
  });

  test("mixed kinds: a row about one kind is null for the other and does not highlight because of it", () => {
    const rows = buildRows([india({ mbbsSeats: 150 }), abroad({ teachingLanguage: "English", seatsForIndians: 50 })]);
    expect(row(rows, "mbbsSeats")).toMatchObject({ values: [150, null], differs: false }); // only one college it applies to
    expect(row(rows, "teachingLanguage")).toMatchObject({ values: [null, "English"], differs: false });
  });

  test("mixed kinds with two foreign colleges: the foreign row compares only the foreign ones", () => {
    const rows = buildRows([india({}), abroad({ teachingLanguage: "English" }), abroad({ teachingLanguage: "Russian" })]);
    expect(row(rows, "teachingLanguage")).toMatchObject({ values: [null, "English", "Russian"], differs: true });
  });

  test("a fact that is absent is null", () => {
    const rows = buildRows([india({ totalCourseFeeInr: 100 }), india({})]);
    expect(row(rows, "totalCourseFeeInr")).toMatchObject({ values: [100, null], differs: true });
  });

  test("rows keep the fixed order and every row has a group and a unit", () => {
    const rows = buildRows([india({}), india({})]);
    expect(rows[0]!.key).toBe("ownership");
    expect(rows.at(-1)!.key).toBe("closingRankState");
    for (const r of rows) {
      expect(r.group).toBeTruthy();
      expect(r.unit).toBeTruthy();
    }
  });
});

describe("parseSlugs", () => {
  const fieldMsg = (raw: string) => {
    try {
      parseSlugs(raw);
    } catch (e: any) {
      return { status: e.status, path: e.fields?.[0]?.path as string };
    }
    return null;
  };
  test("trims, lower-cases and removes repeats, keeping order", () => expect(parseSlugs(" B-College , a-college,b-college ")).toEqual(["b-college", "a-college"]));
  test("fewer than 2 different, or more than 3, is a 422 on `slugs`", () => {
    expect(fieldMsg("a")).toEqual({ status: 422, path: "slugs" });
    expect(fieldMsg("a,a, A")).toEqual({ status: 422, path: "slugs" });
    expect(fieldMsg("")).toEqual({ status: 422, path: "slugs" });
    expect(fieldMsg("a,b,c,d")).toEqual({ status: 422, path: "slugs" });
  });
  test("characters that are not letters, numbers or dashes are refused", () => expect(fieldMsg("a,b c")).toEqual({ status: 422, path: "slugs" }));
});
