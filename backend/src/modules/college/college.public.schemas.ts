import type { TSchema } from "@sinclair/typebox";
import { t } from "elysia";

// Public college shapes (Phase 4e). Only what is safe and useful to show: no staff notes, no import metadata, no internal status.

const iso = t.String({ format: "date-time" });
const nullable = <T extends TSchema>(s: T) => t.Union([s, t.Null()]);

export const PublicOwnershipSchema = t.Union([t.Literal("GOVERNMENT"), t.Literal("PRIVATE"), t.Literal("DEEMED"), t.Literal("TRUST")]);
export const NmcAlertSchema = t.Union([t.Literal("NONE"), t.Literal("ADVISORY"), t.Literal("WARNING")], {
  description: "Highest severity among the active NMC notices that apply to the college (its own, or its country's). NONE = no active notice.",
});

const CountryRef = t.Object({ slug: t.String(), name: t.String() });
const StateRef = t.Object({ slug: t.String(), name: t.String(), code: t.String() });

export const CollegeCardSchema = t.Object(
  {
    slug: t.String({ description: "The page is `/colleges/<slug>`" }),
    kind: t.Union([t.Literal("INDIA"), t.Literal("ABROAD")], { description: "Decides which page layout to use" }),
    name: t.String(),
    shortName: nullable(t.String()),
    city: t.String(),
    country: nullable(CountryRef),
    state: nullable(StateRef),
    ownership: nullable(PublicOwnershipSchema),
    establishedYear: nullable(t.Integer()),
    heroImageUrl: nullable(t.String()),
    courseLengthMonths: nullable(t.Integer()),
    totalCourseFeeInr: nullable(t.Integer({ description: "Whole-course fee (all years) in rupees at the current exchange rate" })),
    mbbsSeats: nullable(t.Integer({ description: "INDIA colleges: number of MBBS seats. null for foreign colleges." })),
    badges: t.Object(
      {
        nmcAlert: NmcAlertSchema,
        nmcRecognised: nullable(t.Boolean({ description: "INDIA colleges: recognised by NMC. null for foreign colleges." })),
        wdomsListed: nullable(t.Union([t.Literal("LISTED"), t.Literal("NOT_LISTED"), t.Literal("UNKNOWN")], { description: "ABROAD colleges: listed in WDOMS. null for Indian colleges." })),
        meetsNmc2021: nullable(t.Union([t.Literal("MEETS"), t.Literal("DOES_NOT_MEET"), t.Literal("UNKNOWN")], { description: "ABROAD colleges: NMC 2021 rules. null for Indian colleges." })),
      },
      { description: "The coloured chips on a college card" },
    ),
    dataCheckedAt: nullable(
      t.String({ format: "date-time", description: "The OLDEST check date among the facts shown, so this never overstates how fresh the data is" }),
    ),
  },
  { description: "A college as shown on a card or in a list" },
);

const Count = (extra: Record<string, TSchema>) => t.Object({ ...extra, count: t.Integer() });

export const CollegeListSchema = t.Object({
  items: t.Array(CollegeCardSchema),
  total: t.Integer({ description: "Colleges matching the filters, across all pages" }),
  page: t.Integer(),
  pageSize: t.Integer(),
  totalPages: t.Integer(),
  facets: t.Object(
    {
      countries: t.Array(Count({ slug: t.String(), name: t.String() })),
      states: t.Array(Count({ slug: t.String(), name: t.String(), code: t.String() })),
      ownership: t.Array(Count({ value: PublicOwnershipSchema })),
      totalFeeInr: t.Object({ min: nullable(t.Integer()), max: nullable(t.Integer()) }, { description: "Cheapest and dearest whole-course fee among all listed colleges (of the requested `kind`, if given), for a budget slider" }),
    },
    { description: "Filter options with counts, computed over ALL listed colleges (not narrowed by the current filters, so the options do not jump around). The one exception is `kind`: when it is given, `ownership` and `totalFeeInr` cover only that kind. `countries` always counts foreign colleges and `states` Indian ones" },
  ),
});

export const PublicFeeSchema = t.Object(
  {
    total: t.Number({ description: "Whole-course fee (all years: tuition + hostel + other) in `currency`, as the college quotes it" }),
    currency: t.String({ description: "3-letter code, e.g. USD, RUB, INR" }),
    rateToInr: t.Number({ description: "Rupees per unit of `currency` used for the conversion (1 for INR)" }),
    totalInr: t.Integer({ description: "`total` in whole rupees at today's rate (same as `totalCourseFeeInr`)" }),
    rateAsOf: nullable(t.String({ format: "date", description: "Date of the exchange rate used; null for INR. Show next to the converted amount." })),
    checkedAt: nullable(iso),
  },
  { description: "The whole-course fee (D-293). One figure for the full course; there is no year-by-year breakdown." },
);

export const PublicNoticeSchema = t.Object({
  title: t.String(),
  url: t.String(),
  publishedAt: iso,
  severity: t.Union([t.Literal("ADVISORY"), t.Literal("WARNING")]),
  scope: t.Union([t.Literal("COLLEGE"), t.Literal("COUNTRY")], { description: "COLLEGE = about this college; COUNTRY = applies to every college in its country" }),
  checkedAt: iso,
});

export const CollegePageSchema = t.Object(
  {
    slug: t.String(),
    kind: t.Union([t.Literal("INDIA"), t.Literal("ABROAD")]),
    name: t.String(),
    shortName: nullable(t.String()),
    city: t.String(),
    detailLevel: t.Union([t.Literal("FULL"), t.Literal("BASIC")], {
      description:
        "FULL = staff have checked the college and marked it ready. BASIC = an Indian college shown before its details are checked (name, place, ownership and closing ranks only); show a \"details being checked\" note. Missing details come back empty or null.",
    }),
    indexable: t.Boolean({ description: "false for BASIC pages: add `noindex` so search engines skip them until the details are checked" }),
    country: nullable(t.Object({ slug: t.String(), name: t.String(), typicalFlightFromDelhi: nullable(t.String()) })),
    state: nullable(StateRef),
    ownership: nullable(PublicOwnershipSchema),
    establishedYear: nullable(t.Integer()),
    courseLengthMonths: nullable(t.Integer()),
    description: nullable(t.String()),
    heroImageUrl: nullable(t.String()),
    websiteUrl: nullable(t.String()),
    totalCourseFeeInr: nullable(t.Integer()),
    fee: t.Union([PublicFeeSchema, t.Null()], { description: "null while the fee is not on file (or cannot be converted to rupees yet)" }),
    india: nullable(
      t.Object({
        nmcRecognised: nullable(t.Boolean()),
        nmcRecognitionCheckedAt: nullable(iso),
        mbbsSeats: nullable(t.Integer()),
        hospital: t.Object({ name: nullable(t.String()), beds: nullable(t.Integer()), dailyOutpatients: nullable(t.Integer()) }),
        serviceBond: nullable(t.Object({ years: t.Integer(), penaltyInr: nullable(t.Integer()) }, { description: "`{ years: 0, penaltyInr: null }` = the college has no service bond; `null` = not recorded yet, so do not say there is no bond" })),
        stipendInr: nullable(t.Integer({ description: "Monthly internship stipend" })),
        domicileRule: nullable(t.String()),
      }),
    ),
    closingRanksSummary: nullable(
      t.Object(
        {
          latestYear: t.Integer({ description: "Newest counselling year with closing ranks" }),
          rowCount: t.Integer({ description: "How many closing-rank rows the college has (all years)" }),
        },
        { description: "Indian colleges with closing ranks only; null otherwise. Load the rows with `GET /colleges/{slug}/closing-ranks`." },
      ),
    ),
    abroad: nullable(
      t.Object({
        wdoms: t.Object({ status: t.Union([t.Literal("LISTED"), t.Literal("NOT_LISTED"), t.Literal("UNKNOWN")]), id: nullable(t.String()), url: nullable(t.String()), checkedAt: nullable(iso) }),
        nmc2021: t.Object({
          status: t.Union([t.Literal("MEETS"), t.Literal("DOES_NOT_MEET"), t.Literal("UNKNOWN")]),
          lengthOk: nullable(t.Boolean()),
          englishOk: nullable(t.Boolean()),
          internshipOk: nullable(t.Boolean()),
          checkedAt: nullable(iso),
        }),
        teachingLanguage: nullable(t.String()),
        languageNote: nullable(t.String()),
        internshipMonths: nullable(t.Integer()),
        intakeMonths: t.Array(t.Integer({ description: "1 to 12" })),
        seatsForIndians: nullable(t.Integer()),
        eligibility: nullable(t.Record(t.String(), t.String())),
        documents: t.Array(t.String()),
      }),
    ),
    nmc: t.Object(
      {
        alert: NmcAlertSchema,
        notices: t.Array(PublicNoticeSchema, { description: "Active notices, newest first. Show them in red when `alert` is not NONE." }),
        checkedAt: nullable(iso),
      },
      { description: "`checkedAt`: when the NMC position was last checked, for the \"No NMC alert found\" chip" },
    ),
    sources: t.Array(
      t.Object({ purpose: t.String(), title: t.String(), publisher: nullable(t.String()), url: nullable(t.String()), checkedAt: iso }),
      { description: "\"Sources and dates\"" },
    ),
    dataCheckedAt: nullable(iso),
    faqs: t.Array(t.Object({ question: t.String(), answer: t.String() })),
    nearby: t.Array(CollegeCardSchema, { description: "Up to 4 other listed colleges in the same city, then the same state or country" }),
    updatedAt: iso,
  },
  { description: "Everything a college page shows. The `kind` decides the layout and whether `india` or `abroad` is filled." },
);
