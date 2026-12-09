// Plain-words search for the College Finder (plan §5.2, step 5a, D-281). Regex and keyword rules only, no LLM (D-005).
// Pure: the caller passes the place names to recognise, so this file needs no database and is tested on its own.
//
//   parseQuery("private mbbs in UP under 80 lakh", dict)
//     -> filters { ownership: [PRIVATE], stateSlugs: [uttar-pradesh], budgetInr: 8000000 }
//        interpretedAs [ownership chip, state chip, budget chip], words [], unparsed []

export type ParsedOwnership = "GOVERNMENT" | "PRIVATE" | "DEEMED";

export interface PlaceEntry {
  slug: string;
  name: string;
  aliases: readonly string[];
}
export interface CountryEntry extends PlaceEntry {
  nearIndia: boolean;
}
export interface ParseDict {
  states: readonly PlaceEntry[];
  countries: readonly CountryEntry[];
}

export type ChipType = "BUDGET" | "OWNERSHIP" | "STATE" | "SCOPE" | "COUNTRY" | "NEAR_INDIA" | "LANGUAGE" | "COURSE_LENGTH" | "SORT" | "WORDS";

export interface Chip {
  type: ChipType;
  /** Machine value: rupees for BUDGET, an enum or slug otherwise. */
  value: string | number;
  /** Plain words for the chip, e.g. "Budget up to ₹80 lakh". */
  label: string;
  /** The part of the text it came from. */
  text: string;
}

export interface ParsedQuery {
  filters: {
    budgetInr?: number;
    ownership?: ParsedOwnership[];
    stateSlugs?: string[];
    scope?: "INDIA" | "ABROAD";
    countrySlugs?: string[];
    nearIndia?: boolean;
    teachingLanguage?: "ENGLISH";
    courseYears?: number;
    sort?: "fee_asc";
  };
  /** Leftover words, matched against college names and cities by the caller. */
  words: string[];
  interpretedAs: Chip[];
  /** Bits that looked like something but could not be used (e.g. a number with no unit). */
  unparsed: string[];
}

export const MAX_QUERY_LENGTH = 200;

/** Words that carry no meaning for the search (and "medical", which every college name has). */
const STOP = new Set([
  "mbbs", "college", "colleges", "medical", "university", "universities", "in", "at", "for", "with", "and", "or", "the", "a", "an", "of", "to",
  "me", "my", "show", "find", "list", "best", "top", "good", "seat", "seats", "admission", "study", "studying", "want", "which", "can", "i", "get",
  "is", "are", "from", "near", "fee", "fees", "budget", "course", "options", "option", "please", "where", "what", "under", "below",
  "upto", "within", "less", "than", "max", "maximum", "rs", "inr", "₹", "lakh", "lakhs", "lac", "lacs", "crore", "crores", "cr", "neet", "ug",
]);

const fmtLakh = (inr: number) => {
  if (inr >= 10_000_000) return `₹${+(inr / 10_000_000).toFixed(2)} crore`;
  if (inr >= 100_000) return `₹${+(inr / 100_000).toFixed(2)} lakh`;
  return `₹${new Intl.NumberFormat("en-IN").format(inr)}`;
};

const OWNERSHIP_WORDS: Array<[RegExp, ParsedOwnership, string]> = [
  [/\b(govt\.?|government|gov|sarkari)\b/i, "GOVERNMENT", "Government colleges"],
  [/\b(private|pvt\.?)\b/i, "PRIVATE", "Private colleges"],
  [/\bdeemed( universit(y|ies))?\b/i, "DEEMED", "Deemed universities"],
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function parseQuery(raw: string, dict: ParseDict): ParsedQuery {
  const out: ParsedQuery = { filters: {}, words: [], interpretedAs: [], unparsed: [] };
  let text = ` ${raw.slice(0, MAX_QUERY_LENGTH).replace(/\s+/g, " ").trim()} `;
  // Remove a matched part so later rules (and the leftover words) do not see it again.
  const take = (m: RegExpExecArray) => {
    text = text.slice(0, m.index) + " ".repeat(m[0].length) + text.slice(m.index + m[0].length);
  };
  const chip = (type: ChipType, value: string | number, label: string, from: string) => out.interpretedAs.push({ type, value, label, text: from.trim() });

  // ---- budget: "under 35 lakh", "upto 1.2 cr", "₹35,00,000", "below 50L", "budget 40 lakhs" ----
  const budgetRe =
    /(?:\b(?:under|below|up ?to|upto|within|max(?:imum)?|less than|budget(?: of| is)?|around|about)\s*|<\s*)?(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(lakhs?|lacs?|l|crores?|cr|k)?\b/gi;
  for (let m = budgetRe.exec(text); m; m = budgetRe.exec(text)) {
    const [whole, numText, unitRaw] = m;
    const hasKeyword = /^\s*(under|below|up ?to|upto|within|max|less|budget|around|about|<)/i.test(whole) || /₹|rs|inr/i.test(whole);
    const unit = (unitRaw ?? "").toLowerCase();
    const n = Number(numText!.replace(/,/g, ""));
    let inr: number | null = null;
    if (/^(lakhs?|lacs?|l)$/.test(unit)) inr = Math.round(n * 100_000);
    else if (/^(crores?|cr)$/.test(unit)) inr = Math.round(n * 10_000_000);
    else if (unit === "k") inr = Math.round(n * 1000);
    else if (hasKeyword && n >= 100_000) inr = Math.round(n); // a plain rupee amount
    else if (hasKeyword && n > 0 && n < 1000) inr = Math.round(n * 100_000); // "under 40" -> 40 lakh, the usual way of saying it
    if (inr === null) continue; // e.g. "6 year": left for the course-length rule
    if (out.filters.budgetInr === undefined && inr > 0) {
      out.filters.budgetInr = inr;
      chip("BUDGET", inr, `Budget up to ${fmtLakh(inr)}`, whole);
    }
    take(m);
    budgetRe.lastIndex = 0;
  }

  // ---- course length: "6 years", "5 yr" ----
  const yearsRe = /\b(\d{1,2})\s*(?:-\s*)?(?:years?|yrs?)\b/gi;
  for (let m = yearsRe.exec(text); m; m = yearsRe.exec(text)) {
    const y = Number(m[1]);
    if (y >= 4 && y <= 7 && out.filters.courseYears === undefined) {
      out.filters.courseYears = y;
      chip("COURSE_LENGTH", y, `${y}-year course`, m[0]);
    } else out.unparsed.push(m[0].trim());
    take(m);
    yearsRe.lastIndex = 0;
  }

  // ---- fixed phrases ----
  const phrase = (re: RegExp, on: (m: RegExpExecArray) => void) => {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    for (let m = g.exec(text); m; m = g.exec(text)) {
      on(m);
      take(m);
      g.lastIndex = 0;
    }
  };
  phrase(/\bnear(?:by)? india\b/i, (m) => {
    if (!out.filters.nearIndia) chip("NEAR_INDIA", "true", "Near India (Nepal, Bangladesh)", m[0]);
    out.filters.nearIndia = true;
    out.filters.scope = "ABROAD";
  });
  phrase(/\b(abroad|overseas|foreign|outside india)\b/i, (m) => {
    if (out.filters.scope !== "ABROAD") chip("SCOPE", "ABROAD", "Abroad", m[0]);
    out.filters.scope = "ABROAD";
  });
  phrase(/\b(?:in )?india\b/i, (m) => {
    if (!out.filters.scope) {
      out.filters.scope = "INDIA";
      chip("SCOPE", "INDIA", "In India", m[0]);
    }
  });
  phrase(/\benglish(?: medium)?\b/i, (m) => {
    if (!out.filters.teachingLanguage) chip("LANGUAGE", "ENGLISH", "Taught in English", m[0]);
    out.filters.teachingLanguage = "ENGLISH";
  });
  phrase(/\b(cheap(?:est)?|low(?:est)? fees?|affordable|lowest cost|low cost|budget friendly)\b/i, (m) => {
    if (!out.filters.sort) chip("SORT", "fee_asc", "Cheapest first", m[0]);
    out.filters.sort = "fee_asc";
  });
  for (const [re, value, label] of OWNERSHIP_WORDS) {
    phrase(re, (m) => {
      const list = (out.filters.ownership ??= []);
      if (!list.includes(value)) {
        list.push(value);
        chip("OWNERSHIP", value, label, m[0]);
      }
    });
  }

  // ---- places: longest names first so "west bengal" wins over "bengal"; short aliases only as whole words ----
  type Place = { slug: string; name: string; key: string; kind: "STATE" | "COUNTRY"; nearIndia?: boolean };
  const places: Place[] = [];
  for (const s of dict.states) for (const k of [s.name, ...s.aliases]) places.push({ slug: s.slug, name: s.name, key: k.toLowerCase(), kind: "STATE" });
  for (const c of dict.countries) for (const k of [c.name, ...c.aliases]) places.push({ slug: c.slug, name: c.name, key: k.toLowerCase(), kind: "COUNTRY", nearIndia: c.nearIndia });
  places.sort((a, b) => b.key.length - a.key.length || a.key.localeCompare(b.key));
  for (const p of places) {
    if (p.key.length < 2 || p.key === "india") continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(p.key)}(?![\\p{L}\\p{N}])`, "iu");
    const m = re.exec(text);
    if (!m) continue;
    take(m);
    if (p.kind === "STATE") {
      const list = (out.filters.stateSlugs ??= []);
      if (!list.includes(p.slug)) {
        list.push(p.slug);
        chip("STATE", p.slug, p.name, m[0]);
      }
    } else {
      const list = (out.filters.countrySlugs ??= []);
      if (!list.includes(p.slug)) {
        list.push(p.slug);
        chip("COUNTRY", p.slug, p.name, m[0]);
      }
      out.filters.scope = "ABROAD";
    }
  }
  if (out.filters.stateSlugs?.length && !out.filters.scope) out.filters.scope = "INDIA";

  // ---- what is left: name/city words ----
  for (const w of text.toLowerCase().split(/[\s,;/]+/)) {
    const word = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!word || STOP.has(word)) continue;
    if (/^\d+(\.\d+)?$/.test(word)) {
      out.unparsed.push(word);
      continue;
    }
    if (word.length < 3) continue;
    if (!out.words.includes(word)) out.words.push(word);
  }
  if (out.words.length) chip("WORDS", out.words.join(" "), `Name or city: ${out.words.join(" ")}`, out.words.join(" "));
  return out;
}
