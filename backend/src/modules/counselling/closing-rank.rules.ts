// Rules shared by the closing-rank admin API and the bulk upload (Phase 5b, history.md D-211 onwards).
// Pure functions only: parsing what counselling lists publish, and the checks that do not need the database.

/** OPEN = the seat has no category and is open to every student (D-269). */
export type Category = "GENERAL" | "EWS" | "OBC" | "SC" | "ST" | "OPEN";
export type Quota = "ALL_INDIA" | "STATE" | "MANAGEMENT" | "NRI" | "DEEMED" | "CENTRAL_INSTITUTE" | "ESIC" | "OTHER";
export type Round = "ROUND_1" | "ROUND_2" | "ROUND_3" | "MOP_UP" | "STRAY" | "SPECIAL_STRAY";
export type Level = "CENTRAL" | "STATE";

export const CATEGORIES: readonly Category[] = ["GENERAL", "EWS", "OBC", "SC", "ST", "OPEN"];
export const QUOTAS: readonly Quota[] = ["ALL_INDIA", "STATE", "MANAGEMENT", "NRI", "DEEMED", "CENTRAL_INSTITUTE", "ESIC", "OTHER"];
export const ROUNDS: readonly Round[] = ["ROUND_1", "ROUND_2", "ROUND_3", "MOP_UP", "STRAY", "SPECIAL_STRAY"];

/** Order used when listing rows: earlier rounds first. */
export const ROUND_ORDER: Record<Round, number> = { ROUND_1: 1, ROUND_2: 2, ROUND_3: 3, MOP_UP: 4, STRAY: 5, SPECIAL_STRAY: 6 };
export const QUOTA_ORDER: Record<Quota, number> = { ALL_INDIA: 1, STATE: 2, CENTRAL_INSTITUTE: 3, DEEMED: 4, ESIC: 5, MANAGEMENT: 6, NRI: 7, OTHER: 8 };

export const RANK_MAX = 5_000_000;
export const YEAR_MIN = 2015;
export const yearMax = (now = new Date()) => now.getUTCFullYear() + 1;

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_]+/g, " ").replace(/\s*([/-])\s*/g, "$1");

// ---- category ----------------------------------------------------------------------------------

const CATEGORY_ALIASES: Record<string, Category> = {
  general: "GENERAL", gen: "GENERAL", gn: "GENERAL", ur: "GENERAL", unreserved: "GENERAL", open: "GENERAL", oc: "GENERAL",
  gm: "GENERAL", "general merit": "GENERAL", "open category": "GENERAL",
  ews: "EWS", "gen-ews": "EWS", "general-ews": "EWS", "economically weaker section": "EWS",
  obc: "OBC", "obc-ncl": "OBC", "obc ncl": "OBC", bc: "OBC", "other backward class": "OBC", "other backward classes": "OBC",
  sc: "SC", "scheduled caste": "SC",
  st: "ST", "scheduled tribe": "ST",
  // No category on the seat: open to every student (D-269). Plain "open" stays GENERAL: state lists use it for the general merit seat.
  "open to all": "OPEN", "open to all students": "OPEN", "all": "OPEN", "all categories": "OPEN", "any": "OPEN", "any category": "OPEN",
  "no category": "OPEN", "none": "OPEN", "not given": "OPEN", "(not given)": "OPEN",
};

/** The label stored when a list gives no category for the seat (deemed and private seats). */
export const OPEN_LABEL = "Open to all";

export interface ParsedCategory {
  /** One of the 5 national categories or OPEN, or null when the list's category does not map to one. */
  category: Category | null;
  /** The label as published, cleaned of a PwD marker and extra spaces. */
  label: string;
  /** True when the label itself carried a PwD marker ("SC-PwD", "OBC PH"). */
  pwd: boolean;
}

const PWD_SUFFIX = /[\s\-/(]*(pwd|ph|pwbd|divyang)\)?$/i;

/** "OBC-NCL" -> OBC; "SC PwD" -> SC + pwd; "MBC/DNC" -> null (kept as the label); "" -> OPEN ("Open to all"). */
export function parseCategory(raw: string): ParsedCategory {
  let label = raw.trim().replace(/\s+/g, " ");
  if (!label) return { category: "OPEN", label: OPEN_LABEL, pwd: false };
  let pwd = false;
  if (PWD_SUFFIX.test(label) && label.replace(PWD_SUFFIX, "").trim()) {
    label = label.replace(PWD_SUFFIX, "").trim();
    pwd = true;
  }
  return { category: CATEGORY_ALIASES[norm(label)] ?? null, label, pwd };
}

export const UNMAPPED_CATEGORY_WARNING = (label: string) =>
  `Category "${label}" is not one of the 5 national categories (General, EWS, OBC, SC, ST). It will be shown on the college page but not used by the College Finder. Pick the matching national category if there is one, or "Open to all" if the seat has no category.`;

// ---- quota -------------------------------------------------------------------------------------

const QUOTA_ALIASES: Array<[RegExp, Quota]> = [
  [/^(aiq|all india( quota)?|all-india( quota)?|15 ?%( aiq| quota)?|ai)$/, "ALL_INDIA"],
  [/^(state( quota)?|sq|85 ?%( state| quota)?|state government quota|govt quota|government quota)$/, "STATE"],
  [/^(management( quota)?|mq|private( quota)?)$/, "MANAGEMENT"],
  [/^(nri( quota)?|nri sponsored)$/, "NRI"],
  [/^(deemed( university| univ)?( quota)?|du deemed)$/, "DEEMED"],
  [/^(aiims|jipmer|central univ(ersity)?( quota)?|cu|bhu|amu|delhi univ(ersity)?( quota)?|du|ip univ(ersity)?|open seat( quota)?|central institute)$/, "CENTRAL_INSTITUTE"],
  [/^(esic( quota)?|ip quota|insured persons?( quota)?)$/, "ESIC"],
];

export interface ParsedQuota {
  quota: Quota;
  /** The list's own words, kept when they say more than the enum (always for OTHER). */
  label: string | null;
}

export function parseQuota(raw: string): ParsedQuota {
  const n = norm(raw);
  const upper = raw.trim().toUpperCase().replace(/\s+/g, "_");
  if ((QUOTAS as readonly string[]).includes(upper)) return { quota: upper as Quota, label: null };
  for (const [re, q] of QUOTA_ALIASES) if (re.test(n)) return { quota: q, label: q === "CENTRAL_INSTITUTE" ? raw.trim() : null };
  return { quota: "OTHER", label: raw.trim() };
}

/** The quota part of a row's unique key: the label for OTHER (so two "other" lists at one college stay two rows), "" for every other quota. */
export const quotaKeyOf = (quota: Quota, label: string | null | undefined): string =>
  quota === "OTHER" ? (label ?? "").trim().replace(/\s+/g, " ").toLowerCase() : "";

// ---- round -------------------------------------------------------------------------------------

export function parseRound(raw: string): Round | null {
  const n = norm(raw).replace(/\./g, "");
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if ((ROUNDS as readonly string[]).includes(upper)) return upper as Round;
  const m = n.match(/^(?:r|round|rd)?\s*-?\s*(\d)(?:st|nd|rd|th)?(?: round)?$/) ?? n.match(/^(first|second|third)(?: round)?$/);
  if (m) {
    const k = { first: "1", second: "2", third: "3" }[m[1] as "first"] ?? m[1];
    if (k === "1") return "ROUND_1";
    if (k === "2") return "ROUND_2";
    if (k === "3") return "ROUND_3";
    return null;
  }
  if (/^mop[\s-]?up( round)?$/.test(n)) return "MOP_UP";
  if (/^special stray( vacancy)?( round)?$/.test(n)) return "SPECIAL_STRAY";
  if (/^stray( vacancy| round| vacancy round)?$/.test(n)) return "STRAY";
  return null;
}

export const ROUND_HINT = 'Use 1, 2, 3, "Mop-up", "Stray" or "Special stray".';

// ---- consistency ---------------------------------------------------------------------------------

const CENTRAL_QUOTAS: ReadonlySet<Quota> = new Set(["ALL_INDIA", "DEEMED", "CENTRAL_INSTITUTE", "ESIC"]);

/** STATE quota from a central body is wrong (error). A central quota from a state body is unusual (warning). */
export function quotaBodyCheck(quota: Quota, level: Level, bodyName: string): { error?: string; warning?: string } {
  if (quota === "STATE" && level === "CENTRAL") return { error: `${bodyName} is a central counselling body, so it does not allot state-quota seats. Pick the state's own counselling body, or a different quota.` };
  if (CENTRAL_QUOTAS.has(quota) && level === "STATE") return { warning: `${quota.replace(/_/g, " ").toLowerCase()} seats are usually allotted by MCC, not by ${bodyName}. Check the counselling body.` };
  return {};
}

export interface RankValues {
  year: number;
  closingRank: number;
  closingScore?: number | null;
  stateRank?: number | null;
  seats?: number | null;
}

/** Field problems as { path, message }; empty when valid. */
export function rangeProblems(v: RankValues, now = new Date()): Array<{ path: string; message: string }> {
  const out: Array<{ path: string; message: string }> = [];
  const yMax = yearMax(now);
  if (!Number.isInteger(v.year) || v.year < YEAR_MIN || v.year > yMax) out.push({ path: "year", message: `Enter a year from ${YEAR_MIN} to ${yMax}.` });
  if (!Number.isInteger(v.closingRank) || v.closingRank < 1 || v.closingRank > RANK_MAX) out.push({ path: "closingRank", message: `Enter the closing All-India Rank as a whole number from 1 to ${RANK_MAX.toLocaleString("en-IN")}.` });
  if (v.closingScore != null && (!Number.isInteger(v.closingScore) || v.closingScore < -180 || v.closingScore > 720)) out.push({ path: "closingScore", message: "Enter the NEET score as a whole number from -180 to 720." });
  if (v.stateRank != null && (!Number.isInteger(v.stateRank) || v.stateRank < 1 || v.stateRank > RANK_MAX)) out.push({ path: "stateRank", message: "Enter the state rank as a whole number of 1 or more." });
  if (v.seats != null && (!Number.isInteger(v.seats) || v.seats < 0 || v.seats > 10_000)) out.push({ path: "seats", message: "Enter the seats as a whole number from 0 to 10,000." });
  return out;
}

/** A closing rank above the number of candidates who sat NEET that year cannot be right. */
export function appearedWarning(closingRank: number, year: number, appeared: number | null | undefined): string | null {
  if (!appeared || closingRank <= appeared) return null;
  return `The closing rank ${closingRank.toLocaleString("en-IN")} is higher than the ${appeared.toLocaleString("en-IN")} candidates who appeared in NEET ${year}. Check the number.`;
}

export interface RoundPoint { round: Round; closingRank: number }

/**
 * Closing ranks normally go UP in later rounds (more seats reach weaker ranks). A later round with a rank less than half the
 * earlier round's is usually a typo, so it is flagged (never refused: it can be real).
 */
export function roundDropWarning(row: RoundPoint, others: readonly RoundPoint[]): string | null {
  for (const o of others) {
    const earlier = ROUND_ORDER[o.round] < ROUND_ORDER[row.round] ? o : ROUND_ORDER[o.round] > ROUND_ORDER[row.round] ? row : null;
    const later = earlier === o ? row : earlier === row ? o : null;
    if (!earlier || !later) continue;
    if (later.closingRank * 2 < earlier.closingRank) {
      return `The ${roundName(later.round)} closing rank (${later.closingRank.toLocaleString("en-IN")}) is much lower than the ${roundName(earlier.round)} one (${earlier.closingRank.toLocaleString("en-IN")}). Closing ranks usually rise in later rounds; check for a typo.`;
    }
  }
  return null;
}

export const roundName = (r: Round) => ({ ROUND_1: "round 1", ROUND_2: "round 2", ROUND_3: "round 3", MOP_UP: "mop-up round", STRAY: "stray round", SPECIAL_STRAY: "special stray round" })[r];
