// The READY GATE (history.md D-087) and the rupee fee total (D-293). Pure functions: no database access, so they are easy to test
// and the same code answers "what is missing?" on the admin screen and "may this go live?" on the Mark ready button.
//
// A college goes live only when every item below is filled. Each problem has a `path` the admin screen can highlight
// and a plain-words `message` that says what to do.

export interface Missing {
  path: string;
  message: string;
}

export interface ReadinessInput {
  kind: "INDIA" | "ABROAD";
  name: string;
  city: string;
  stateId: string | null;
  countryId: string | null;
  ownership: string | null;
  description: string | null;
  courseLengthMonths: number | null;
  india: {
    nmcRecognised: boolean | null;
    nmcRecognitionCheckedAt: Date | null;
    mbbsSeats: number | null;
    hospitalName: string | null;
  } | null;
  abroad: {
    wdomsListed: "LISTED" | "NOT_LISTED" | "UNKNOWN";
    wdomsCheckedAt: Date | null;
    teachingLanguage: string | null;
    intakeMonths: number[];
    nmcLengthOk: boolean | null;
    nmcEnglishOk: boolean | null;
    nmcInternshipOk: boolean | null;
    nmcCheckedAt: Date | null;
  } | null;
  /** Whole-course fee in `feeCurrency` (D-293). */
  totalFee: number | null;
  feeCurrency: string | null;
  sourceLinkCount: number;
  /** Currencies that have an exchange rate on file (INR never needs one). */
  currenciesWithRate: ReadonlySet<string>;
}

const blank = (v: string | null | undefined) => !v || !v.trim();

export function checkReadiness(c: ReadinessInput): Missing[] {
  const out: Missing[] = [];
  const need = (path: string, message: string) => out.push({ path, message });

  if (blank(c.name)) need("name", "Add the college name.");
  if (blank(c.city)) need("city", "Add the city.");
  if (!c.ownership) need("ownership", "Choose the ownership (government, private, deemed or trust).");
  if (blank(c.description)) need("description", "Write a short description in your own words.");
  if (!c.courseLengthMonths) need("courseLengthMonths", "Add the course length in months, internship included.");

  if (c.kind === "INDIA") {
    if (!c.stateId) need("stateId", "Choose the state.");
    if (!c.india || c.india.nmcRecognised === null) need("india.nmcRecognised", "Say whether the college is recognised by NMC.");
    if (!c.india?.nmcRecognitionCheckedAt) need("india.nmcRecognitionCheckedAt", "Add the date you last checked NMC recognition.");
    if (c.india?.mbbsSeats == null) need("india.mbbsSeats", "Add the number of MBBS seats.");
    if (blank(c.india?.hospitalName)) need("india.hospitalName", "Add the name of the attached hospital.");
  } else {
    if (!c.countryId) need("countryId", "Choose the country.");
    const a = c.abroad;
    if (!a || a.wdomsListed === "UNKNOWN") need("abroad.wdomsListed", "Say whether the college is listed in WDOMS (listed or not listed).");
    if (!a?.wdomsCheckedAt) need("abroad.wdomsCheckedAt", "Add the date you last checked WDOMS.");
    if (blank(a?.teachingLanguage)) need("abroad.teachingLanguage", "Add the language of teaching.");
    if (!a || a.intakeMonths.length === 0) need("abroad.intakeMonths", "Add at least one intake month.");
    if (a?.nmcLengthOk == null) need("abroad.nmcLengthOk", "Answer whether the course length meets the NMC 2021 rule.");
    if (a?.nmcEnglishOk == null) need("abroad.nmcEnglishOk", "Answer whether teaching in English meets the NMC 2021 rule.");
    if (a?.nmcInternshipOk == null) need("abroad.nmcInternshipOk", "Answer whether the internship meets the NMC 2021 rule.");
    if (!a?.nmcCheckedAt) need("abroad.nmcCheckedAt", "Add the date you checked the NMC 2021 rules for this college.");
  }

  if (c.sourceLinkCount === 0) need("sources", "Add at least one source (an official page or notice) with the date you checked it.");

  // Fee (D-293): one whole-course figure, in a currency we can convert to rupees.
  if (c.totalFee === null || !c.feeCurrency) {
    need("totalFee", "Add the total course fee (all years, tuition + hostel + other) and its currency.");
  } else if (c.feeCurrency !== "INR" && !c.currenciesWithRate.has(c.feeCurrency)) {
    need("feeCurrency", `The fee is in ${c.feeCurrency}, but there is no ${c.feeCurrency} exchange rate yet. Add it on the Exchange rates page.`);
  }
  return out;
}

/** Rupees per unit of `currency` (1 for INR), or undefined when there is no rate on file. */
export const rateFor = (currency: string, rates: ReadonlyMap<string, number>): number | undefined => (currency === "INR" ? 1 : rates.get(currency));

/**
 * Whole-course fee in rupees at today's rate, or null when it cannot be stated honestly: no fee yet, or no exchange rate
 * for its currency. (A guessed total would wrongly pass a student's budget filter.)
 */
export function courseTotalInr(totalFee: number | null, feeCurrency: string | null, rates: ReadonlyMap<string, number>): number | null {
  if (totalFee === null || !feeCurrency) return null;
  const rate = rateFor(feeCurrency, rates);
  return rate === undefined ? null : Math.round(totalFee * rate);
}

/** "Meets NMC 2021 rules", worked out from the three answers: any "no" -> DOES_NOT_MEET; all "yes" -> MEETS; otherwise not yet known. */
export function nmc2021Status(p: { nmcLengthOk: boolean | null; nmcEnglishOk: boolean | null; nmcInternshipOk: boolean | null }): "MEETS" | "DOES_NOT_MEET" | "UNKNOWN" {
  const v = [p.nmcLengthOk, p.nmcEnglishOk, p.nmcInternshipOk];
  if (v.includes(false)) return "DOES_NOT_MEET";
  return v.every((x) => x === true) ? "MEETS" : "UNKNOWN";
}
