import { describe, expect, test } from "bun:test";
import { checkReadiness, courseTotalInr, rateFor, type ReadinessInput } from "../src/modules/college/college-readiness";

const day = new Date("2026-11-01");
const rates = new Map([["USD", 88.5], ["RUB", 0.95]]);

function abroad(over: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    kind: "ABROAD", name: "Sample University", city: "Kazan", stateId: null, countryId: "c1", ownership: "GOVERNMENT",
    description: "A description.", courseLengthMonths: 72,
    india: null,
    abroad: { wdomsListed: "LISTED", wdomsCheckedAt: day, teachingLanguage: "English", intakeMonths: [9], nmcLengthOk: true, nmcEnglishOk: true, nmcInternshipOk: true, nmcCheckedAt: day },
    totalFee: 39000, feeCurrency: "USD",
    sourceLinkCount: 1,
    currenciesWithRate: new Set(["USD"]),
    ...over,
  };
}

function india(over: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    kind: "INDIA", name: "Sample Medical College", city: "Pune", stateId: "s1", countryId: null, ownership: "PRIVATE",
    description: "A description.", courseLengthMonths: 66,
    india: { nmcRecognised: true, nmcRecognitionCheckedAt: day, mbbsSeats: 150, hospitalName: "Sample Hospital" },
    abroad: null,
    totalFee: 4500000, feeCurrency: "INR",
    sourceLinkCount: 1,
    currenciesWithRate: new Set(),
    ...over,
  };
}

const paths = (i: ReadinessInput) => checkReadiness(i).map((m) => m.path);

describe("checkReadiness", () => {
  test("a fully filled abroad college and a fully filled India college have nothing missing", () => {
    expect(checkReadiness(abroad())).toEqual([]);
    expect(checkReadiness(india())).toEqual([]);
  });

  test("an empty draft lists everything that is needed, each with a path and a plain-words message", () => {
    const m = checkReadiness(abroad({ name: "", city: " ", ownership: null, description: null, courseLengthMonths: null, countryId: null, abroad: null, totalFee: null, feeCurrency: null, sourceLinkCount: 0 }));
    expect(m.map((x) => x.path)).toEqual([
      "name", "city", "ownership", "description", "courseLengthMonths", "countryId",
      "abroad.wdomsListed", "abroad.wdomsCheckedAt", "abroad.teachingLanguage", "abroad.intakeMonths",
      "abroad.nmcLengthOk", "abroad.nmcEnglishOk", "abroad.nmcInternshipOk", "abroad.nmcCheckedAt", "sources", "totalFee",
    ]);
    for (const x of m) expect(x.message.length).toBeGreaterThan(10);
  });

  test("each abroad requirement is enforced on its own", () => {
    const a = abroad().abroad!;
    expect(paths(abroad({ abroad: { ...a, wdomsListed: "UNKNOWN" } }))).toEqual(["abroad.wdomsListed"]);
    expect(paths(abroad({ abroad: { ...a, wdomsListed: "NOT_LISTED" } }))).toEqual([]); // "not listed" is a valid, checked answer
    expect(paths(abroad({ abroad: { ...a, wdomsCheckedAt: null } }))).toEqual(["abroad.wdomsCheckedAt"]);
    expect(paths(abroad({ abroad: { ...a, teachingLanguage: "  " } }))).toEqual(["abroad.teachingLanguage"]);
    expect(paths(abroad({ abroad: { ...a, intakeMonths: [] } }))).toEqual(["abroad.intakeMonths"]);
    expect(paths(abroad({ abroad: { ...a, nmcEnglishOk: null } }))).toEqual(["abroad.nmcEnglishOk"]);
    expect(paths(abroad({ abroad: { ...a, nmcInternshipOk: false } }))).toEqual([]); // "does not meet" is still a checked answer
    expect(paths(abroad({ abroad: { ...a, nmcCheckedAt: null } }))).toEqual(["abroad.nmcCheckedAt"]);
  });

  test("each India requirement is enforced on its own", () => {
    const i = india().india!;
    expect(paths(india({ stateId: null }))).toEqual(["stateId"]);
    expect(paths(india({ india: { ...i, nmcRecognised: null } }))).toEqual(["india.nmcRecognised"]);
    expect(paths(india({ india: { ...i, nmcRecognised: false } }))).toEqual([]);
    expect(paths(india({ india: { ...i, nmcRecognitionCheckedAt: null } }))).toEqual(["india.nmcRecognitionCheckedAt"]);
    expect(paths(india({ india: { ...i, mbbsSeats: null } }))).toEqual(["india.mbbsSeats"]);
    expect(paths(india({ india: { ...i, hospitalName: "" } }))).toEqual(["india.hospitalName"]);
    expect(paths(india({ india: null }))).toEqual(["india.nmcRecognised", "india.nmcRecognitionCheckedAt", "india.mbbsSeats", "india.hospitalName"]);
  });

  test("fee: one whole-course amount with its currency is needed", () => {
    const msg = "Add the total course fee (all years, tuition + hostel + other) and its currency.";
    expect(checkReadiness(abroad({ totalFee: null, feeCurrency: null }))).toEqual([{ path: "totalFee", message: msg }]);
    expect(checkReadiness(abroad({ totalFee: 39000, feeCurrency: null }))).toEqual([{ path: "totalFee", message: msg }]);
    expect(checkReadiness(abroad({ totalFee: null, feeCurrency: "USD" }))).toEqual([{ path: "totalFee", message: msg }]);
    expect(checkReadiness(abroad({ totalFee: 0 }))).toEqual([]); // a free course is a valid, checked answer
  });

  test("a non-INR fee needs an exchange rate; INR never does", () => {
    expect(checkReadiness(abroad({ feeCurrency: "RUB" }))).toEqual([
      { path: "feeCurrency", message: "The fee is in RUB, but there is no RUB exchange rate yet. Add it on the Exchange rates page." },
    ]);
    expect(checkReadiness(abroad({ feeCurrency: "INR", currenciesWithRate: new Set() }))).toEqual([]);
  });

  test("a college with no sources cannot go live even if everything else is filled", () => {
    expect(checkReadiness(abroad({ sourceLinkCount: 0 }))).toEqual([{ path: "sources", message: expect.stringContaining("at least one source") }]);
  });
});

describe("fee totals", () => {
  test("rupees = total x rate, rounded once to whole rupees; INR needs no rate", () => {
    expect(courseTotalInr(33003, "USD", rates)).toBe(Math.round(33003 * 88.5));
    expect(courseTotalInr(4500000.5, "INR", new Map())).toBe(4500001);
    expect(rateFor("INR", new Map())).toBe(1);
    expect(rateFor("EUR", rates)).toBeUndefined();
  });

  test("changing a rate changes the total (this is what the Exchange rates page relies on)", () => {
    expect(courseTotalInr(33000, "USD", new Map([["USD", 90]]))! - courseTotalInr(33000, "USD", new Map([["USD", 88.5]]))!).toBe(33000 * 1.5);
  });

  test("the total is null whenever it could not be stated honestly", () => {
    expect(courseTotalInr(null, "USD", rates)).toBeNull(); // no fee yet
    expect(courseTotalInr(33000, null, rates)).toBeNull(); // no currency
    expect(courseTotalInr(33000, "EUR", rates)).toBeNull(); // no rate for EUR
  });
});
