// Compare (step 5a; plan §5.3): the matrix rows and the "differs" rule. Pure functions, no database access, so they are
// easy to test. The service gathers the facts of each college; this file decides which rows exist and which differ.

export type Cell = string | number | boolean | null;
export type Kind = "INDIA" | "ABROAD";
export type RowUnit = "TEXT" | "INR" | "MONTHS" | "YEARS" | "COUNT" | "BOOLEAN" | "RANK" | "STATUS" | "YEAR";
export type RowGroup = "BASICS" | "FEES" | "COURSE" | "RECOGNITION" | "ADMISSION";
export type AppliesTo = Kind | "BOTH";

export interface RowDef {
  key: string;
  label: string;
  group: RowGroup;
  unit: RowUnit;
  appliesTo: AppliesTo;
}

/** The rows, in the order the page shows them. */
export const ROW_DEFS: readonly RowDef[] = [
  { key: "ownership", label: "Type of college", group: "BASICS", unit: "STATUS", appliesTo: "BOTH" },
  { key: "establishedYear", label: "Established", group: "BASICS", unit: "YEAR", appliesTo: "BOTH" },
  { key: "totalCourseFeeInr", label: "Total course fee", group: "FEES", unit: "INR", appliesTo: "BOTH" },
  { key: "year1TuitionInr", label: "Tuition, year 1", group: "FEES", unit: "INR", appliesTo: "BOTH" },
  { key: "year1HostelInr", label: "Hostel, year 1", group: "FEES", unit: "INR", appliesTo: "BOTH" },
  { key: "courseLengthMonths", label: "Course length", group: "COURSE", unit: "MONTHS", appliesTo: "BOTH" },
  { key: "teachingLanguage", label: "Teaching language", group: "COURSE", unit: "TEXT", appliesTo: "ABROAD" },
  { key: "hospitalBeds", label: "Hospital beds", group: "COURSE", unit: "COUNT", appliesTo: "INDIA" },
  { key: "serviceBondYears", label: "Service bond", group: "COURSE", unit: "YEARS", appliesTo: "INDIA" },
  { key: "stipendInr", label: "Monthly internship stipend", group: "COURSE", unit: "INR", appliesTo: "INDIA" },
  { key: "nmcRecognised", label: "Recognised by NMC", group: "RECOGNITION", unit: "BOOLEAN", appliesTo: "INDIA" },
  { key: "wdomsStatus", label: "Listed in WDOMS", group: "RECOGNITION", unit: "STATUS", appliesTo: "ABROAD" },
  { key: "nmc2021Status", label: "Meets NMC 2021 rules", group: "RECOGNITION", unit: "STATUS", appliesTo: "ABROAD" },
  { key: "nmcAlert", label: "NMC alert", group: "RECOGNITION", unit: "STATUS", appliesTo: "BOTH" },
  { key: "mbbsSeats", label: "MBBS seats", group: "ADMISSION", unit: "COUNT", appliesTo: "INDIA" },
  { key: "seatsForIndians", label: "Seats for Indian students", group: "ADMISSION", unit: "COUNT", appliesTo: "ABROAD" },
  { key: "intakeMonths", label: "Intake months", group: "ADMISSION", unit: "TEXT", appliesTo: "ABROAD" },
  { key: "flightFromDelhi", label: "Flight from Delhi", group: "ADMISSION", unit: "TEXT", appliesTo: "ABROAD" },
  { key: "closingRankNational", label: "Last closing rank, All-India / deemed quota", group: "ADMISSION", unit: "RANK", appliesTo: "INDIA" },
  { key: "closingRankState", label: "Last closing rank, state quota (home-state students only)", group: "ADMISSION", unit: "RANK", appliesTo: "INDIA" },
];

/** One college's facts, keyed by row key. A fact that is missing or not recorded is null (or simply absent). */
export interface CollegeFacts {
  kind: Kind;
  facts: Partial<Record<string, Cell>>;
}

export interface MatrixRow extends RowDef {
  /** One value per college, in the order the colleges were given. null = not recorded, or the row does not apply to that college. */
  values: Cell[];
  /** true when the colleges the row applies to do not all show the same value. */
  differs: boolean;
}

/**
 * Do these values differ? A value next to "not recorded" counts as different, because we cannot claim they are the same.
 * All values missing = no difference to highlight. Fewer than 2 values = nothing to compare.
 */
export function differs(values: Cell[]): boolean {
  if (values.length < 2) return false;
  if (values.every((v) => v === null)) return false;
  const first = values[0];
  return values.some((v) => v !== first);
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Intake months 1-12 as "Feb, Sep" (sorted, no repeats); null when none are recorded. */
export function monthsText(months: readonly number[]): string | null {
  const names = [...new Set(months)].filter((m) => Number.isInteger(m) && m >= 1 && m <= 12).sort((a, b) => a - b).map((m) => MONTH_NAMES[m - 1]!);
  return names.length ? names.join(", ") : null;
}

const applies = (def: RowDef, kind: Kind) => def.appliesTo === "BOTH" || def.appliesTo === kind;

/** The matrix for these colleges (given order). A row is present only when it applies to at least one of them. */
export function buildRows(colleges: readonly CollegeFacts[]): MatrixRow[] {
  const rows: MatrixRow[] = [];
  for (const def of ROW_DEFS) {
    const relevant = colleges.filter((c) => applies(def, c.kind));
    if (relevant.length === 0) continue;
    const values = colleges.map((c) => (applies(def, c.kind) ? (c.facts[def.key] ?? null) : null));
    // Only the colleges the row applies to are compared with each other: a foreign college has no MBBS-seat figure, and that must not highlight the row.
    const comparable = colleges.flatMap((c, i) => (applies(def, c.kind) ? [values[i]!] : []));
    rows.push({ ...def, values, differs: differs(comparable) });
  }
  return rows;
}
