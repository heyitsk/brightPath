import { t } from "elysia";

const nullable = <T extends Parameters<typeof t.Union>[0][number]>(s: T, description?: string) => t.Union([s, t.Null()], description ? { description } : {});

export const FinderCategorySchema = t.Union([t.Literal("GENERAL"), t.Literal("EWS"), t.Literal("OBC"), t.Literal("SC"), t.Literal("ST")], {
  description: "The student's NEET category",
});
export const FinderOwnershipSchema = t.Union([t.Literal("GOVERNMENT"), t.Literal("PRIVATE"), t.Literal("DEEMED")]);
const slug = t.String({ minLength: 1, maxLength: 120, pattern: "^[a-zA-Z0-9-]+$" });

export const FinderSearchBody = t.Object({
  score: t.Optional(t.Integer({ minimum: -180, maximum: 720, description: "NEET (UG) score. Send `score` or `rank`, not both." })),
  rank: t.Optional(t.Integer({ minimum: 1, maximum: 5_000_000, description: "All-India Rank, if the student already has it. Send `score` or `rank`, not both." })),
  category: FinderCategorySchema,
  pwd: t.Optional(t.Boolean({ description: "true if the student has a benchmark disability (PwD). Default false." })),
  homeStateSlug: t.String({ minLength: 1, maxLength: 60, pattern: "^[a-zA-Z0-9-]+$", description: "The student's home (domicile) state, e.g. `uttar-pradesh`. Decides which state-quota seats count." }),
  budgetInr: t.Optional(t.Integer({ minimum: 0, maximum: 2_000_000_000, description: "Whole-course budget in rupees. Colleges with a known fee above it are left out; colleges whose fees are not checked yet stay, with a note." })),
  ownership: t.Optional(t.Array(FinderOwnershipSchema, { maxItems: 3, description: "Only these kinds of college. PRIVATE includes trust-run colleges (`ownership` TRUST in the results)" })),
  stateSlugs: t.Optional(t.Array(slug, { maxItems: 40, description: "Only colleges in these states" })),
  text: t.Optional(t.String({ maxLength: 200, description: 'The search box in plain words, e.g. "private in UP under 1 crore". Structured fields win over what is read from it.' })),
  cursor: t.Optional(t.String({ maxLength: 40, description: "`india.nextCursor` from the previous answer (unlocked results only)" })),
});

const ChipSchema = t.Object({
  type: t.Union(
    [
      t.Literal("BUDGET"), t.Literal("OWNERSHIP"), t.Literal("STATE"), t.Literal("SCOPE"), t.Literal("COUNTRY"),
      t.Literal("NEAR_INDIA"), t.Literal("LANGUAGE"), t.Literal("COURSE_LENGTH"), t.Literal("SORT"), t.Literal("WORDS"),
    ],
    { description: "What was understood" },
  ),
  value: t.Union([t.String(), t.Number()], { description: "Rupees for BUDGET; an enum value or slug otherwise" }),
  label: t.String({ description: 'Plain words for the chip, e.g. "Budget up to ₹80 lakh"' }),
  text: t.String({ description: "The part of the search text it came from" }),
});

export const ParseResponseSchema = t.Object({
  filters: t.Object({
    budgetInr: t.Optional(t.Integer()),
    ownership: t.Optional(t.Array(FinderOwnershipSchema)),
    stateSlugs: t.Optional(t.Array(t.String())),
    scope: t.Optional(t.Union([t.Literal("INDIA"), t.Literal("ABROAD")])),
    countrySlugs: t.Optional(t.Array(t.String())),
    nearIndia: t.Optional(t.Boolean()),
    teachingLanguage: t.Optional(t.Literal("ENGLISH")),
    courseYears: t.Optional(t.Integer()),
    sort: t.Optional(t.Literal("fee_asc")),
  }),
  words: t.Array(t.String(), { description: "Leftover words, matched against college names and cities" }),
  interpretedAs: t.Array(ChipSchema, { description: "One chip per thing understood, in the order found" }),
  unparsed: t.Array(t.String(), { description: "Bits that could not be used, e.g. a number with no unit" }),
  notes: t.Array(t.String(), { description: "Plain-words notes to show under the chips, e.g. that abroad results are not in the Finder yet" }),
});

const CollegeCardSchema = t.Object({
  slug: t.String({ description: "Link to `/colleges/{slug}`" }),
  name: t.String(),
  shortName: nullable(t.String()),
  city: t.String(),
  state: nullable(t.Object({ slug: t.String(), name: t.String() })),
  ownership: nullable(t.Union([t.Literal("GOVERNMENT"), t.Literal("PRIVATE"), t.Literal("DEEMED"), t.Literal("TRUST")])),
  detailLevel: t.Union([t.Literal("FULL"), t.Literal("BASIC")], { description: "BASIC = details still being checked; fees and seats may be null" }),
  totalCourseFeeInr: nullable(t.Integer(), "null = fees not checked yet"),
  mbbsSeats: nullable(t.Integer()),
});

export const FinderItemSchema = t.Object({
  college: CollegeCardSchema,
  fit: t.Union([t.Literal("LIKELY"), t.Literal("CLOSE"), t.Literal("STRETCH")], {
    description: "LIKELY: last year's closing rank was above even the student's worst likely rank. CLOSE: it falls inside their range. STRETCH: it was a little better than their best likely rank (shown only when nothing else matches).",
  }),
  compared: t.Object(
    {
      year: t.Integer(),
      counsellingBody: t.Object({ code: t.String(), name: t.String() }),
      quota: t.String({ description: "ALL_INDIA, DEEMED, CENTRAL_INSTITUTE or STATE" }),
      quotaLabel: nullable(t.String()),
      category: nullable(t.String(), "GENERAL, EWS, OBC, SC, ST or OPEN"),
      categoryLabel: t.String(),
      isPwd: t.Boolean(),
      round: t.String({ description: "ROUND_1, ROUND_2 or ROUND_3: the Finder compares regular rounds only" }),
      closingRank: t.Integer({ description: "All-India Rank of the last seat; lower is harder" }),
    },
    { description: "The closing rank the fit is based on: the highest one in rounds 1-3 among the seats this student can take" },
  ),
  reasons: t.Array(t.Object({ code: t.String(), text: t.String() }), { description: "Fixed-template reasons; show `text` as-is" }),
});

export const FinderSearchResponse = t.Object({
  outcome: t.Union([t.Literal("OK"), t.Literal("BELOW_CUTOFF"), t.Literal("NO_RANK_DATA")], {
    description: "BELOW_CUTOFF: the score is under the NEET qualifying cut-off (no results). NO_RANK_DATA: no rank can be worked out for that score from the published data (ask for the rank instead).",
  }),
  student: t.Object({
    rankRange: nullable(t.Object({ from: t.Integer(), to: t.Integer() }), "The All-India rank range used; from = best likely rank"),
    basisYear: nullable(t.Integer(), "NEET year whose data turned the score into a rank; null when a rank was given. Can differ from a result's `compared.year` (reason `NEET_YEAR_DIFFERS`)"),
    rankGiven: t.Boolean(),
    category: FinderCategorySchema,
    pwd: t.Boolean(),
    homeState: t.Object({ slug: t.String(), name: t.String() }),
  }),
  india: t.Object({
    items: t.Array(FinderItemSchema, { description: "LIKELY first, then CLOSE (STRETCH only when nothing else matches). Within LIKELY and CLOSE the most sought-after college first (lowest closing rank); within STRETCH the nearest miss first; then by name" }),
    totalMatched: t.Integer(),
    locked: t.Integer({ description: "Results not sent until the student leaves their details (enquiry form → unlock token)" }),
    nextCursor: nullable(t.String(), "More unlocked results: send it back as `cursor`"),
    closingRankYear: nullable(t.Integer(), "The newest counselling year among the closing ranks used. Lists can be from different years: show each result's own `compared.year`"),
  }),
  interpretedAs: ParseResponseSchema.properties.interpretedAs,
  unparsed: ParseResponseSchema.properties.unparsed,
  notes: ParseResponseSchema.properties.notes,
  meta: t.Object({ disclaimer: t.Object({ key: t.String(), version: t.Integer(), text: t.String() }) }),
});
