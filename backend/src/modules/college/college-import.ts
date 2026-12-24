// Bulk upload of COLLEGES (Phase 4a, extended in 4d to India colleges and more columns).
//
// planCollegeRows  -> what the file would do (preview; writes nothing)
// applyCollegePlan -> does it, inside the caller's transaction
//
// Rules (history.md D-084, D-085, D-107):
//  - Every uploaded college starts as a DRAFT. Nothing becomes public by uploading.
//  - A college is recognised by its web address (slug). An existing college is never overwritten: empty fields are filled in,
//    and where the file disagrees with what is stored the stored value is kept and the preview says so.
//  - Problems are reported per row with the file's row number; one bad row never blocks the others.
//  - The fee is the exception (D-293): a "Total fee" in the file REPLACES the stored one (re-uploading new fees is the point),
//    and the preview lists old -> new first. A live college is never left with a fee that cannot be shown in rupees.
//  - The file can carry every detail a college needs to go live: Indian (D-294) and foreign, with the WDOMS listing and the three
//    NMC 2021 answers (D-296). A check date is saved only beside the answers it was given with.
//    The source is linked as the NMC recognition evidence (India) or as "Other" (abroad); a college that already has
//    a source for that purpose keeps it.
import type { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { slugify, slugifyShort } from "../../lib/slug";
import type { LocationBasis } from "../../generated/prisma/client";
import { blankItem, buildPlan, type Plan, type PlanChange, type PlanItem } from "../imports/plan";
import { parseAmount, parseCheckedDate, parseHttpUrl, parseMonths, parseWholeNumber, type Spec } from "../imports/table";
import { assertStillComplete, loadRates, recalcCourseTotals } from "./college.service";

export type CollegeField =
  | "kind" | "country" | "state" | "name" | "city" | "ownership" | "established" | "courseLength" | "website" | "verified" | "note"
  | "teachingLanguage" | "intake" | "internship" | "seatsForIndians" | "mbbsSeats" | "hospital" | "hospitalBeds"
  | "totalFee" | "feeCurrency" | "feeChecked"
  | "description" | "nmcRecognised" | "nmcChecked" | "sourceLink" | "sourceChecked"
  | "wdomsListed" | "wdomsChecked" | "nmcLength" | "nmcEnglish" | "nmcInternship" | "nmc2021Checked";

export const COLLEGE_SHEETS = ["All colleges", "Colleges", "Sheet1"] as const;
export const COLLEGE_SPEC: Spec<CollegeField> = {
  kind: ["kind", "type", "india or abroad"],
  country: ["country"],
  state: ["state", "state/ut"],
  name: ["college", "college name", "name", "university", "institution"],
  city: ["city", "location"],
  ownership: ["ownership", "type of college", "management"],
  established: ["established", "established year", "year established", "founded", "year founded"],
  courseLength: ["course length (months)", "course length months", "course length", "course months", "duration (months)"],
  website: ["website", "website url", "college website", "official website"],
  verified: ["verified", "city check", "location check"],
  note: ["note", "notes", "remarks"],
  teachingLanguage: ["teaching language", "language of teaching", "medium", "medium of instruction"],
  intake: ["intake", "intake months", "intakes"],
  internship: ["internship months", "internship (months)", "internship"],
  seatsForIndians: ["seats for indians", "indian seats", "seats (indians)"],
  mbbsSeats: ["mbbs seats", "seats", "total seats"],
  hospital: ["hospital", "hospital name", "attached hospital"],
  hospitalBeds: ["hospital beds", "beds"],
  totalFee: ["total fee", "total fees", "total course fee", "total course fees", "course fee", "course fees", "fee", "fees", "total fee (all years)"],
  feeCurrency: ["fee currency", "currency", "curr", "ccy"],
  feeChecked: ["fee checked on", "fees checked on", "fee checked", "fee as of"],
  description: ["description", "about", "short description"],
  nmcRecognised: ["nmc recognised", "nmc recognized", "nmc recognition", "recognised by nmc", "recognized by nmc"],
  nmcChecked: ["nmc checked on", "nmc recognition checked on", "nmc checked"],
  sourceLink: ["source link", "source url"],
  sourceChecked: ["source checked on", "source checked"],
  wdomsListed: ["wdoms listing", "wdoms listed", "listed in wdoms", "wdoms"],
  wdomsChecked: ["wdoms checked on", "wdoms checked"],
  nmcLength: ["course length meets nmc 2021", "course length meets nmc 2021 rules"],
  nmcEnglish: ["taught in english for nmc 2021", "taught in english as nmc 2021 rules need", "english meets nmc 2021"],
  nmcInternship: ["internship meets nmc 2021", "internship meets nmc 2021 rules"],
  nmc2021Checked: ["nmc 2021 checked on", "nmc 2021 answers checked on"],
};
export const collegeHeaderOk = (found: ReadonlySet<CollegeField>) => found.has("name") && (found.has("country") || found.has("state"));
export const COLLEGE_NEEDS = 'at least the columns "College" and "Country" (for India colleges "State")';

export type CollegeRow = { line: number; v: Partial<Record<CollegeField, string>> };

const LOCATION_BASIS: Record<string, LocationBasis> = {
  "well-known location": "WELL_KNOWN",
  "city is in the college name": "IN_COLLEGE_NAME",
  "checked online": "CHECKED_ONLINE",
};
const OWNERSHIP: Record<string, "GOVERNMENT" | "PRIVATE" | "DEEMED" | "TRUST"> = {
  government: "GOVERNMENT", govt: "GOVERNMENT", public: "GOVERNMENT", private: "PRIVATE", deemed: "DEEMED", "deemed university": "DEEMED", trust: "TRUST",
};
/** null = the file says it is not confirmed yet, which is the same as "not recorded". */
const YES_NO: Record<string, boolean | null> = {
  yes: true, y: true, true: true, no: false, n: false, false: false,
  "not confirmed": null, "not checked": null, "not checked yet": null, unknown: null, na: null, "n/a": null, "-": null, "—": null,
};
const NMC_ANSWERS: Record<string, boolean | null> = {
  ...YES_NO, recognised: true, recognized: true, "yes (by act of parliament)": true, "not recognised": false, "not recognized": false,
};
const WDOMS_ANSWERS: Record<string, boolean | null> = { ...YES_NO, listed: true, "not listed": false };
/** The three NMC 2021 answers: file column, stored field, name in messages. */
const NMC_2021 = [
  ["nmcLength", "nmcLengthOk", "Course length meets NMC 2021"],
  ["nmcEnglish", "nmcEnglishOk", "Taught in English for NMC 2021"],
  ["nmcInternship", "nmcInternshipOk", "Internship meets NMC 2021"],
] as const;
const KINDS: Record<string, "INDIA" | "ABROAD"> = { india: "INDIA", indian: "INDIA", abroad: "ABROAD", foreign: "ABROAD", overseas: "ABROAD", international: "ABROAD" };

/** What committing one row changes. For CREATE it is the whole college; for UPDATE only the fields being filled. */
export interface CollegeApply {
  kind: "INDIA" | "ABROAD";
  slug: string;
  name: string;
  city: string;
  stateId: string | null;
  countryId: string | null;
  base: Prisma.CollegeUncheckedUpdateInput;
  /** Set when the row carries a fee; null = leave the stored fee alone. `checkedAt` null = the day the file is saved. */
  fee: { total: number; currency: string; checkedAt: Date | null } | null;
  india: Prisma.CollegeIndiaProfileUncheckedUpdateInput;
  abroad: Prisma.CollegeAbroadProfileUncheckedUpdateInput;
  /** Source to link; null = none to add. `checkedAt` null = the day the file is saved. */
  source: { url: string; purpose: "NMC_RECOGNITION" | "OTHER"; checkedAt: Date | null } | null;
}

const existingInclude = { indiaProfile: true, abroadProfile: true, sourceLinks: { include: { source: { select: { url: true } } } } } satisfies Prisma.CollegeInclude;
type Existing = Prisma.CollegeGetPayload<{ include: typeof existingInclude }>;
const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v instanceof Date ? dateOnly(v) : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));
/** For messages: a whole description would drown the preview. */
const brief = (s: string) => (s.length > 80 ? `${s.slice(0, 77)}...` : s);
/** The same address however it was typed ("https://nmc.org.in" and "https://nmc.org.in/"). */
const normUrl = (u: string) => (URL.canParse(u) ? new URL(u).toString() : u);
const money = (currency: string, n: number) => `${currency} ${n.toLocaleString(currency === "INR" ? "en-IN" : "en-US", { maximumFractionDigits: 2 })}`;
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

/** Compares the file's rows with the database and says what saving would do. Writes nothing. */
export async function planCollegeRows(rows: CollegeRow[]): Promise<Plan<CollegeApply>> {
  const [countries, states, existing, rates] = await Promise.all([
    prisma.country.findMany({ select: { id: true, name: true, slug: true, aliases: true } }),
    prisma.state.findMany({ select: { id: true, name: true, slug: true, code: true, aliases: true } }),
    prisma.college.findMany({ include: existingInclude }),
    loadRates(prisma),
  ]);
  const countryByKey = new Map<string, { id: string; name: string }>();
  for (const c of countries) {
    countryByKey.set(slugify(c.name), c);
    countryByKey.set(c.slug, c);
    for (const a of c.aliases) countryByKey.set(slugify(a), c);
  }
  const stateByKey = new Map<string, { id: string; name: string; slug: string }>();
  for (const s of states) {
    stateByKey.set(slugify(s.name), s);
    stateByKey.set(s.slug, s);
    stateByKey.set(s.code.toLowerCase(), s);
    for (const a of s.aliases) stateByKey.set(slugify(a), s);
  }
  const bySlug = new Map(existing.map((c) => [c.slug, c]));
  const usedNewSlugs = new Set<string>();
  const seenInFile = new Set<string>();

  const items = rows.map(({ line, v }): PlanItem<CollegeApply> => {
    const name = v.name ?? "";
    const item: PlanItem<CollegeApply> = { ...blankItem(line, name), apply: null };
    const fail = (message: string): PlanItem<CollegeApply> => ({ ...item, action: "ERROR", message });
    const problems: string[] = [];
    const warnings: string[] = [];
    const take = <T>(p: { ok: true; value: T } | { ok: false; message: string }): T | undefined => (p.ok ? p.value : (problems.push(p.message), undefined));

    // ---- kind, place ----
    const explicit = v.kind ? KINDS[v.kind.toLowerCase()] : undefined;
    if (v.kind && !explicit) return fail(`"${v.kind}" is not a known Kind. Use India or Abroad (or leave the column empty).`);
    const countryIsIndia = v.country ? slugify(v.country) === "india" : false;
    if (!explicit && v.state && v.country && !countryIsIndia) return fail("This row has both a Country and a State. Fill only one (State for Indian colleges, Country for foreign ones), or set Kind.");
    const kind = explicit ?? (v.state || countryIsIndia ? "INDIA" : v.country ? "ABROAD" : undefined);
    if (!kind) return fail("Country is empty. Give a Country for foreign colleges, or a State for Indian ones.");

    let place: { id: string; name: string; slug: string };
    if (kind === "INDIA") {
      if (v.country && !countryIsIndia) return fail(`An Indian college cannot have the country "${v.country}". Leave Country empty or use India.`);
      if (!v.state) return fail("State is empty. Indian colleges need a State.");
      const s = stateByKey.get(slugify(v.state));
      if (!s) return fail(`State "${v.state}" is not in the states list.`);
      place = s;
    } else {
      if (v.state) return fail("A foreign college has a country, not a state. Remove the State or set Kind to India.");
      if (!v.country) return fail("Country is empty.");
      const c = countryByKey.get(slugify(v.country));
      if (!c) return fail(`Country "${v.country}" is not in the countries list. Add it under Countries first.`);
      place = { ...c, slug: slugify(c.name) };
    }
    if (!name) return fail("College name is empty.");
    if (!v.city) return fail("City is empty.");
    if (name.length > 200) return fail("College name is longer than 200 characters.");
    if (v.city.length > 100) return fail("City is longer than 100 characters.");

    // ---- optional values (all checked before anything is decided) ----
    const ownership = v.ownership ? OWNERSHIP[v.ownership.toLowerCase()] : undefined;
    if (v.ownership && !ownership) problems.push(`Ownership "${v.ownership}" is not known. Use Government, Private, Deemed or Trust.`);
    const established = v.established ? take(parseWholeNumber("Established year", v.established, 1500, new Date().getFullYear())) : undefined;
    const courseLength = v.courseLength ? take(parseWholeNumber("Course length (months)", v.courseLength, 12, 144)) : undefined;
    const website = v.website ? take(parseHttpUrl("Website", v.website)) : undefined;
    let basis: LocationBasis | undefined;
    if (v.verified) {
      basis = LOCATION_BASIS[v.verified.toLowerCase()];
      if (!basis) problems.push(`"${v.verified}" is not a known value for Verified. Use "Well-known location", "City is in the college name" or "Checked online".`);
    }
    if (v.hospital && v.hospital.length > 200) problems.push("Hospital name is longer than 200 characters.");
    if (v.teachingLanguage && v.teachingLanguage.length > 80) problems.push("Teaching language is longer than 80 characters.");

    if (v.description && v.description.length > 5000) problems.push("Description is longer than 5000 characters.");
    const sourceUrl = v.sourceLink ? take(parseHttpUrl("Source link", v.sourceLink)) : undefined;
    const sourceChecked = v.sourceChecked ? take(parseCheckedDate("Source checked on", v.sourceChecked)) : undefined;
    if (!v.sourceLink && v.sourceChecked) warnings.push("Source checked on was given without a Source link, so it was ignored.");
    const source: CollegeApply["source"] = sourceUrl ? { url: sourceUrl, purpose: kind === "INDIA" ? "NMC_RECOGNITION" : "OTHER", checkedAt: sourceChecked ?? null } : null;

    const india: Record<string, unknown> = {};
    const abroad: Record<string, unknown> = {};
    if (kind === "INDIA") {
      if (v.mbbsSeats) { const n = take(parseWholeNumber("MBBS seats", v.mbbsSeats, 1, 2000)); if (n !== undefined) india.mbbsSeats = n; }
      if (v.hospital) india.hospitalName = v.hospital;
      if (v.hospitalBeds) { const n = take(parseWholeNumber("Hospital beds", v.hospitalBeds, 0, 20000)); if (n !== undefined) india.hospitalBeds = n; }
      if (v.nmcRecognised) {
        const answer = NMC_ANSWERS[v.nmcRecognised.toLowerCase()];
        if (answer === undefined) problems.push(`NMC recognised "${v.nmcRecognised}" is not known. Use Yes or No (or leave it empty if it is not confirmed).`);
        else if (answer === null) warnings.push(`NMC recognised is "${v.nmcRecognised}", so it stays empty. The college cannot go live until it is Yes or No.`);
        else india.nmcRecognised = answer;
      }
      if (v.nmcChecked) {
        const d = take(parseCheckedDate("NMC checked on", v.nmcChecked));
        // A date with no answer beside it would vouch for whatever is entered later.
        if (d && india.nmcRecognised !== undefined) india.nmcRecognitionCheckedAt = d;
        else if (d && !v.nmcRecognised) warnings.push("NMC checked on was given without NMC recognised, so it was ignored.");
      }
      if (v.wdomsListed || v.wdomsChecked || v.nmc2021Checked || NMC_2021.some(([f]) => v[f])) warnings.push("The WDOMS and NMC 2021 columns only apply to foreign colleges, so they were ignored.");
      for (const f of ["teachingLanguage", "intake", "internship", "seatsForIndians"] as const) if (v[f]) warnings.push(`The ${f === "seatsForIndians" ? "Seats for Indians" : f === "teachingLanguage" ? "Teaching language" : f === "intake" ? "Intake" : "Internship"} column only applies to foreign colleges, so it was ignored.`);
    } else {
      if (v.teachingLanguage) abroad.teachingLanguage = v.teachingLanguage;
      if (v.intake) { const m = take(parseMonths("Intake", v.intake)); if (m) abroad.intakeMonths = m; }
      if (v.internship) { const n = take(parseWholeNumber("Internship months", v.internship, 0, 60)); if (n !== undefined) abroad.internshipMonths = n; }
      if (v.seatsForIndians) { const n = take(parseWholeNumber("Seats for Indians", v.seatsForIndians, 0, 5000)); if (n !== undefined) abroad.seatsForIndians = n; }
      for (const f of ["mbbsSeats", "hospital", "hospitalBeds"] as const) if (v[f]) warnings.push(`The ${f === "mbbsSeats" ? "MBBS seats" : f === "hospital" ? "Hospital" : "Hospital beds"} column only applies to Indian colleges, so it was ignored.`);
      const answer = (label: string, text: string | undefined, known: Record<string, boolean | null>, use: string): boolean | undefined => {
        if (!text) return undefined;
        const a = known[text.toLowerCase()];
        if (a === undefined) problems.push(`${label} "${text}" is not known. Use ${use} (or leave it empty if it is not checked yet).`);
        else if (a === null) warnings.push(`${label} is "${text}", so it stays empty. The college cannot go live until it is ${use}.`);
        return a ?? undefined;
      };
      const listed = answer("WDOMS listing", v.wdomsListed, WDOMS_ANSWERS, "Listed or Not listed");
      if (listed !== undefined) abroad.wdomsListed = listed ? "LISTED" : "NOT_LISTED";
      for (const [f, key, label] of NMC_2021) { const a = answer(label, v[f], YES_NO, "Yes or No"); if (a !== undefined) abroad[key] = a; }
      // A date without its answers would vouch for whatever is entered later.
      if (v.wdomsChecked) {
        const d = take(parseCheckedDate("WDOMS checked on", v.wdomsChecked));
        if (d && listed !== undefined) abroad.wdomsCheckedAt = d;
        else if (d) warnings.push("WDOMS checked on was given without a WDOMS listing answer, so it was ignored.");
      }
      if (v.nmc2021Checked) {
        const d = take(parseCheckedDate("NMC 2021 checked on", v.nmc2021Checked));
        if (d && NMC_2021.every(([, key]) => abroad[key] !== undefined)) abroad.nmcCheckedAt = d;
        else if (d) warnings.push("NMC 2021 checked on was given without all three NMC 2021 answers, so it was ignored.");
      }
      if (v.nmcRecognised || v.nmcChecked) warnings.push("The NMC recognised and NMC checked on columns only apply to Indian colleges, so they were ignored.");
    }

    // ---- fee (D-293): one whole-course amount; Indian colleges default to INR ----
    let fee: CollegeApply["fee"] = null;
    const totalFee = v.totalFee ? take(parseAmount("Total fee", v.totalFee)) : undefined;
    const feeChecked = v.feeChecked ? take(parseCheckedDate("Fee checked on", v.feeChecked)) : undefined;
    const currency = v.feeCurrency ? v.feeCurrency.trim().toUpperCase() : kind === "INDIA" ? "INR" : undefined;
    if (v.feeCurrency && !/^[A-Z]{3}$/.test(currency!)) problems.push(`Fee currency "${v.feeCurrency}" must be a 3-letter code such as USD or INR.`);
    else if (totalFee !== undefined && !currency) problems.push("Fee currency is empty. Give the currency the total fee is in (USD, RUB, INR ...).");
    if (!v.totalFee && v.feeCurrency) warnings.push("Fee currency was given without a Total fee, so it was ignored.");
    if (!v.totalFee && v.feeChecked) warnings.push("Fee checked on was given without a Total fee, so it was ignored.");
    if (totalFee !== undefined && currency && !problems.length) {
      fee = { total: totalFee, currency, checkedAt: feeChecked ?? null };
      if (currency !== "INR" && !rates.has(currency)) warnings.push(`There is no ${currency} exchange rate yet, so the rupee total stays empty until one is added on the Exchange rates page.`);
    }
    if (problems.length) return fail(problems.join(" "));

    const base: Record<string, unknown> = {};
    if (ownership) base.ownership = ownership;
    if (established !== undefined) base.establishedYear = established;
    if (courseLength !== undefined) base.courseLengthMonths = courseLength;
    if (website) base.websiteUrl = website;
    if (basis) base.locationBasis = basis;
    if (v.note) base.internalNotes = v.note;
    if (v.description) base.description = v.description;

    const dupKey = `${kind}|${place.id}|${name.toLowerCase()}`;
    if (seenInFile.has(dupKey)) return fail(`"${name}" appears twice for ${place.name}. Remove one of the rows.`);
    seenInFile.add(dupKey);

    // ---- slug: plain name first; on a clash with a different college add the place, then a number ----
    const root = slugifyShort(name);
    if (!root) return fail("College name has no letters or digits to build a web address from.");
    const candidates = [root, `${root}-${place.slug}`, ...Array.from({ length: 8 }, (_, i) => `${root}-${place.slug}-${i + 2}`)];
    let slug: string | null = null;
    let match: Existing | undefined;
    for (const cand of candidates) {
      const owner = bySlug.get(cand);
      if (owner) {
        const samePlace = kind === "INDIA" ? owner.stateId === place.id : owner.countryId === place.id;
        if (owner.kind === kind && samePlace && owner.name.toLowerCase() === name.toLowerCase()) {
          slug = cand;
          match = owner;
          break;
        }
        continue; // taken by a different college
      }
      if (!usedNewSlugs.has(cand)) { slug = cand; break; }
    }
    if (!slug) return fail("Could not build a unique web address for this college.");

    const detail = [v.city, ownership ? ownership.charAt(0) + ownership.slice(1).toLowerCase() : null, fee ? `fee ${money(fee.currency, fee.total)}` : null].filter(Boolean).join(", ");
    const labelled = { ...item, label: `${name} (${place.name})`, detail, slug, warnings };
    const apply = (b: object, i: object, a: object, f: CollegeApply["fee"], s: CollegeApply["source"]): CollegeApply => ({ kind, slug: slug!, name, city: v.city!, stateId: kind === "INDIA" ? place.id : null, countryId: kind === "ABROAD" ? place.id : null, base: b, india: i, abroad: a, fee: f, source: s });

    if (!match) {
      usedNewSlugs.add(slug);
      return { ...labelled, action: "CREATE", message: null, apply: apply(base, india, abroad, fee, source) };
    }

    // ---- existing college: fill what is empty, keep what staff have, say where the file disagrees ----
    const changes: PlanChange[] = [];
    const fillBase: Record<string, unknown> = {};
    const fillIndia: Record<string, unknown> = {};
    const fillAbroad: Record<string, unknown> = {};
    const consider = (field: string, current: unknown, uploaded: unknown, into: Record<string, unknown>, key: string) => {
      if (uploaded === undefined) return;
      const empty = current === null || current === undefined || current === "" || (Array.isArray(current) && current.length === 0);
      if (empty) { into[key] = uploaded; changes.push({ field, current: null, uploaded: brief(show(uploaded)) }); }
      else if (show(current) !== show(uploaded)) warnings.push(`Kept the stored ${field} "${brief(show(current))}" (the file says "${brief(show(uploaded))}").`);
    };
    if (v.city && v.city !== match.city) warnings.push(`Kept the stored city "${match.city}" (the file says "${v.city}").`);
    consider("ownership", match.ownership, base.ownership, fillBase, "ownership");
    consider("established year", match.establishedYear, base.establishedYear, fillBase, "establishedYear");
    consider("course length (months)", match.courseLengthMonths, base.courseLengthMonths, fillBase, "courseLengthMonths");
    consider("website", match.websiteUrl, base.websiteUrl, fillBase, "websiteUrl");
    consider("city check", match.locationBasis, base.locationBasis, fillBase, "locationBasis");
    consider("note", match.internalNotes, base.internalNotes, fillBase, "internalNotes");
    consider("description", match.description, base.description, fillBase, "description");
    if (kind === "INDIA") {
      consider("MBBS seats", match.indiaProfile?.mbbsSeats, india.mbbsSeats, fillIndia, "mbbsSeats");
      consider("hospital", match.indiaProfile?.hospitalName, india.hospitalName, fillIndia, "hospitalName");
      consider("hospital beds", match.indiaProfile?.hospitalBeds, india.hospitalBeds, fillIndia, "hospitalBeds");
      const storedAnswer = match.indiaProfile?.nmcRecognised ?? null;
      consider("NMC recognised", storedAnswer, india.nmcRecognised, fillIndia, "nmcRecognised");
      // The file's date belongs to the file's answer: never put it beside a stored answer that says something else.
      if (storedAnswer === null || storedAnswer === india.nmcRecognised) consider("NMC checked on", match.indiaProfile?.nmcRecognitionCheckedAt, india.nmcRecognitionCheckedAt, fillIndia, "nmcRecognitionCheckedAt");
    } else {
      consider("teaching language", match.abroadProfile?.teachingLanguage, abroad.teachingLanguage, fillAbroad, "teachingLanguage");
      consider("intake months", match.abroadProfile?.intakeMonths, abroad.intakeMonths, fillAbroad, "intakeMonths");
      consider("internship months", match.abroadProfile?.internshipMonths, abroad.internshipMonths, fillAbroad, "internshipMonths");
      consider("seats for Indians", match.abroadProfile?.seatsForIndians, abroad.seatsForIndians, fillAbroad, "seatsForIndians");
      const p = match.abroadProfile;
      const storedListing = p && p.wdomsListed !== "UNKNOWN" ? p.wdomsListed : null;
      consider("WDOMS listing", storedListing, abroad.wdomsListed, fillAbroad, "wdomsListed");
      if (storedListing === null || storedListing === abroad.wdomsListed) consider("WDOMS checked on", p?.wdomsCheckedAt, abroad.wdomsCheckedAt, fillAbroad, "wdomsCheckedAt");
      for (const [, key, label] of NMC_2021) consider(label, p?.[key], abroad[key], fillAbroad, key);
      if (NMC_2021.every(([, key]) => p?.[key] == null || p[key] === abroad[key])) consider("NMC 2021 checked on", p?.nmcCheckedAt, abroad.nmcCheckedAt, fillAbroad, "nmcCheckedAt");
    }
    let addSource: CollegeApply["source"] = null;
    if (source) {
      const stored = match.sourceLinks.filter((l) => l.purpose === source.purpose);
      const same = stored.find((l) => l.source.url && normUrl(l.source.url) === source.url);
      if (!stored.length) {
        addSource = source;
        changes.push({ field: "source", current: null, uploaded: source.url });
      } else if (!same) warnings.push(`Kept the stored source "${brief(stored[0]!.source.url ?? "without a link")}" (the file says "${brief(source.url)}").`);
      else if (source.checkedAt && dateOnly(same.checkedAt) !== dateOnly(source.checkedAt)) warnings.push(`Kept the stored source check date "${dateOnly(same.checkedAt)}" (the file says "${dateOnly(source.checkedAt)}").`);
    }
    const filled = changes.map((c) => c.field);

    // The fee replaces the stored one (unlike the fields above).
    let feeChange: CollegeApply["fee"] = null;
    if (fee) {
      const storedTotal = match.totalFee === null ? null : Number(match.totalFee.toString());
      const amountDiffers = storedTotal !== fee.total || match.feeCurrency !== fee.currency;
      const dateDiffers = fee.checkedAt !== null && (!match.feeCheckedAt || dateOnly(match.feeCheckedAt) !== dateOnly(fee.checkedAt));
      if (amountDiffers || dateDiffers) {
        if (match.status === "READY" && fee.currency !== "INR" && !rates.has(fee.currency)) {
          return { ...labelled, targetId: match.id, action: "ERROR", message: `${name} is live, but there is no ${fee.currency} exchange rate. Add the rate on the Exchange rates page first, or move the college back to draft.` };
        }
        feeChange = fee;
        if (amountDiffers) changes.push({ field: "total fee", current: storedTotal === null ? null : money(match.feeCurrency ?? "", storedTotal), uploaded: money(fee.currency, fee.total) });
        if (fee.checkedAt && dateDiffers) changes.push({ field: "fee checked on", current: match.feeCheckedAt ? dateOnly(match.feeCheckedAt) : null, uploaded: dateOnly(fee.checkedAt) });
      }
    }

    const common = { ...labelled, targetId: match.id, changes };
    if (!changes.length) {
      return match.status === "DRAFT"
        ? { ...common, action: "UNCHANGED", message: null }
        : { ...common, action: "SKIP", message: `Already ${match.status.toLowerCase()}; left as it is.` };
    }
    const parts = [filled.length ? `fills the empty ${filled.join(", ")} only` : null, feeChange ? (match.totalFee === null ? "adds the fee" : "replaces the stored fee") : null].filter(Boolean);
    return {
      ...common, action: "UPDATE", message: `Already exists as a ${match.status.toLowerCase()}; ${parts.join("; ")}.`,
      apply: apply(fillBase, fillIndia, fillAbroad, feeChange, addSource),
    };
  });

  return buildPlan(items, (i) => (i.label.match(/\(([^)]+)\)$/)?.[1] ?? null));
}

/** Writes the plan inside the caller's transaction. Rows with errors, and rows that change nothing, are skipped. */
export async function applyCollegePlan(tx: Prisma.TransactionClient, plan: Plan<CollegeApply>, batchId: string, staffId: string | null): Promise<{ created: number; updated: number; feesSet: number; sourcesLinked: number }> {
  let created = 0;
  let updated = 0;
  const now = new Date();
  const priced: string[] = [];
  const links: Array<{ collegeId: string; source: NonNullable<CollegeApply["source"]> }> = [];
  const feeCols = (f: NonNullable<CollegeApply["fee"]>) => ({ totalFee: f.total, feeCurrency: f.currency, feeCheckedAt: f.checkedAt ?? now });
  for (const item of plan.items) {
    const a = item.apply;
    if (!a) continue;
    if (item.action === "CREATE") {
      const c = await tx.college.create({
        data: {
          ...(a.base as Prisma.CollegeUncheckedCreateInput),
          ...(a.fee ? feeCols(a.fee) : {}),
          slug: a.slug, kind: a.kind, name: a.name, city: a.city, stateId: a.stateId, countryId: a.countryId, status: "DRAFT", importBatchId: batchId,
          ...(a.kind === "INDIA"
            ? { indiaProfile: { create: a.india as Prisma.CollegeIndiaProfileUncheckedCreateWithoutCollegeInput } }
            : { abroadProfile: { create: a.abroad as Prisma.CollegeAbroadProfileUncheckedCreateWithoutCollegeInput } }),
        },
      });
      if (a.fee) priced.push(c.id);
      if (a.source) links.push({ collegeId: c.id, source: a.source });
      created++;
    } else if (item.action === "UPDATE" && item.targetId) {
      const data = { ...a.base, ...(a.fee ? feeCols(a.fee) : {}) };
      if (Object.keys(data).length) await tx.college.update({ where: { id: item.targetId }, data });
      if (a.fee) priced.push(item.targetId);
      if (a.source) links.push({ collegeId: item.targetId, source: a.source });
      if (a.kind === "INDIA" && Object.keys(a.india).length) {
        await tx.collegeIndiaProfile.upsert({ where: { collegeId: item.targetId }, update: a.india, create: { collegeId: item.targetId, ...(a.india as object) } });
      }
      if (a.kind === "ABROAD" && Object.keys(a.abroad).length) {
        await tx.collegeAbroadProfile.upsert({ where: { collegeId: item.targetId }, update: a.abroad, create: { collegeId: item.targetId, ...(a.abroad as object) } });
      }
      updated++;
    }
  }
  if (links.length) {
    // One Source per web address, shared by every college that cites it.
    const idByUrl = new Map<string, string>();
    for (const s of await tx.source.findMany({ where: { url: { not: null } }, select: { id: true, url: true }, orderBy: { id: "asc" } })) {
      const key = normUrl(s.url!);
      if (!idByUrl.has(key)) idByUrl.set(key, s.id);
    }
    for (const { source: s } of links) {
      if (idByUrl.has(s.url)) continue;
      const host = new URL(s.url).hostname.replace(/^www\./, "");
      const made = await tx.source.create({
        data: { kind: host === "nmc.org.in" ? "NMC" : "OTHER", title: host.slice(0, 200), url: s.url, notes: "Added by bulk college upload.", createdById: staffId },
      });
      idByUrl.set(s.url, made.id);
    }
    await tx.collegeSourceLink.createMany({
      data: links.map(({ collegeId, source: s }) => ({ collegeId, sourceId: idByUrl.get(s.url)!, purpose: s.purpose, checkedAt: s.checkedAt ?? now, checkedById: staffId })),
    });
  }
  if (priced.length) {
    await recalcCourseTotals(tx, priced);
    for (const id of priced) await assertStillComplete(tx, id); // safety net: planning already refuses fees that would break a live college
  }
  return { created, updated, feesSet: priced.length, sourcesLinked: links.length };
}
