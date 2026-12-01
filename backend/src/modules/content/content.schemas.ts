import { t } from "elysia";
import { dateInput } from "../reference/reference.schemas";

const uuid = t.String({ format: "uuid" });
const iso = t.String({ format: "date-time" });
const N = <T extends Parameters<typeof t.Union>[0][number]>(s: T, description?: string) => t.Union([s, t.Null()], description ? { description } : {});
const md = (max: number, description: string) => N(t.String({ maxLength: max }), `${description} Markdown; HTML is refused.`);
const line = t.String({ maxLength: 300 });
const inrRange = t.Object({ min: t.Integer({ minimum: 0 }), max: t.Integer({ minimum: 0 }) }, { description: "Whole rupees; min = max shows one figure" });

export const FaqScopeSchema = t.Union(
  [t.Literal("GLOBAL"), t.Literal("RANK_PREDICTOR"), t.Literal("COLLEGE_FINDER"), t.Literal("COUNTRY"), t.Literal("STATE"), t.Literal("GUIDE")],
  { description: "Which page: GLOBAL, RANK_PREDICTOR and COLLEGE_FINDER are site-wide lists; COUNTRY, STATE and GUIDE belong to one page" },
);

export const RecognitionRuleSchema = t.Object({ strong: t.String({ maxLength: 120, description: "The bold part" }), rest: t.String({ maxLength: 300 }) });
export const CostRowSchema = t.Object({ label: t.String({ maxLength: 80 }), perYearInr: inrRange, wholeCourseInr: inrRange });

const contentFields = {
  intro: md(4000, "The introduction."),
  whyStudy: t.Array(line, { maxItems: 12, description: '"Why students choose it": one short line each' }),
  recognitionExplainer: md(4000, "Paragraph above the recognition rules."),
  recognitionRules: t.Array(RecognitionRuleSchema, { maxItems: 6, description: "The NMC 2021 rules in the page's own words" }),
  admissionSteps: t.Array(line, { maxItems: 15, description: '"Who can apply" lines' }),
  cautions: t.Array(line, { maxItems: 12, description: '"What to be careful about" lines' }),
  costRows: t.Array(CostRowSchema, { maxItems: 10, description: "The cost table" }),
  costNote: md(1000, "Note under the cost table."),
  typicalFeeMinInr: N(t.Integer({ minimum: 0, maximum: 2_000_000_000 }), "Whole-course fee range shown in the hero, lower end"),
  typicalFeeMaxInr: N(t.Integer({ minimum: 0, maximum: 2_000_000_000 }), "Upper end"),
  courseLengthMonths: N(t.Integer({ minimum: 12, maximum: 120 })),
  teachingLanguage: N(t.String({ maxLength: 120 })),
  intakeMonths: t.Array(t.Integer({ minimum: 1, maximum: 12 }), { maxItems: 12, description: "Intake months, 1 = January" }),
  winterLow: N(t.String({ maxLength: 120 }), 'e.g. "-15 °C in January"'),
  currency: N(t.String({ pattern: "^[A-Za-z]{3}$" }), "Local currency (ISO code); the page shows today's rate from the exchange-rates page"),
  heroImageUrl: N(t.String({ maxLength: 1000 }), "https:// address"),
  heroImageHint: N(t.String({ maxLength: 200 })),
  writtenBy: N(t.String({ maxLength: 120 })),
  reviewedBy: N(t.String({ maxLength: 120 })),
  seoTitle: N(t.String({ maxLength: 70 })),
  seoDescription: N(t.String({ maxLength: 170 })),
};

export const CountryContentBody = t.Partial(
  t.Object({
    ...contentFields,
    lastCheckedAt: N(dateInput, "When the whole page was last checked against its sources (not in the future)"),
    sources: t.Array(t.Object({ sourceId: uuid, checkedAt: dateInput }), { maxItems: 20, description: "Replaces the page's source list, in order" }),
  }),
  { description: "Send only what changes. Lists replace the stored list." },
);

const SourceOut = t.Object({ title: t.String(), publisher: N(t.String()), url: N(t.String()), checkedAt: iso });

const contentOut = {
  intro: N(t.String()),
  whyStudy: t.Array(t.String()),
  recognitionExplainer: N(t.String()),
  recognitionRules: t.Array(RecognitionRuleSchema),
  admissionSteps: t.Array(t.String()),
  cautions: t.Array(t.String()),
  costRows: t.Array(CostRowSchema),
  costNote: N(t.String()),
  typicalFeeRange: N(t.Object({ minInr: t.Integer(), maxInr: t.Integer() })),
  courseLengthMonths: N(t.Integer()),
  teachingLanguage: N(t.String()),
  intakeMonths: t.Array(t.Integer()),
  winterLow: N(t.String()),
  currency: N(t.String()),
  heroImageUrl: N(t.String()),
  heroImageHint: N(t.String()),
  writtenBy: N(t.String()),
  reviewedBy: N(t.String()),
  seoTitle: N(t.String()),
  seoDescription: N(t.String()),
  lastCheckedAt: N(iso),
  publishedAt: N(iso),
  updatedAt: N(iso),
};

export const FaqAdminSchema = t.Object({ id: uuid, question: t.String(), answer: t.String({ description: "Markdown" }), sort: t.Integer(), isPublished: t.Boolean(), updatedAt: iso });
export const FaqPublicSchema = t.Object({ question: t.String(), answer: t.String({ description: "Markdown" }) });

export const MissingSchema = t.Array(t.Object({ field: t.String(), message: t.String() }), { description: "What publishing still needs; empty = ready to publish" });

export const CountryContentAdminSchema = t.Object({
  country: t.Object({ id: uuid, slug: t.String(), name: t.String(), status: t.Union([t.Literal("LIVE"), t.Literal("COMING_SOON")]) }),
  content: t.Object({
    status: t.Union([t.Literal("DRAFT"), t.Literal("PUBLISHED")], { description: "PUBLISHED pages show on the site once the country is LIVE" }),
    ...contentOut,
    sources: t.Array(t.Object({ sourceId: uuid, title: t.String(), publisher: N(t.String()), url: N(t.String()), checkedAt: iso })),
  }),
  missing: MissingSchema,
  faqs: t.Array(FaqAdminSchema),
});

export const FaqListAdminSchema = t.Object({ scope: FaqScopeSchema, refId: N(uuid), items: t.Array(FaqAdminSchema) });
export const FaqsReplaceBody = t.Object({
  items: t.Array(
    t.Object({
      question: t.String({ minLength: 1, maxLength: 300 }),
      answer: t.String({ minLength: 1, maxLength: 4000, description: "Markdown; HTML is refused" }),
      isPublished: t.Optional(t.Boolean({ description: "false = kept but hidden from the site (default true)" })),
    }),
    { maxItems: 30, description: "The complete list in display order; replaces what was there. [] removes all." },
  ),
});

export const CountryListSchema = t.Object({
  items: t.Array(
    t.Object({
      slug: t.String(),
      name: t.String(),
      isoCode: t.String(),
      status: t.Union([t.Literal("LIVE"), t.Literal("COMING_SOON")]),
      nearIndia: t.Boolean(),
      typicalFlightFromDelhi: N(t.String()),
      liveCollegeCount: t.Integer({ description: "Colleges live on the site (0 for a COMING_SOON country)" }),
      hasPage: t.Boolean({ description: "true = `GET /countries/{slug}` has a page to show" }),
      nmcAlert: t.Boolean({ description: "An active NMC warning covers the country or one of its live colleges" }),
    }),
    { description: "LIVE countries first, then COMING_SOON, each in the staff's sort order" },
  ),
});

export const CountryPageSchema = t.Object({
  country: t.Object({ slug: t.String(), name: t.String(), isoCode: t.String(), nearIndia: t.Boolean(), typicalFlightFromDelhi: N(t.String()) }),
  content: t.Object(contentOut, { description: "Markdown fields are plain text to render as Markdown with HTML switched off" }),
  sources: t.Array(SourceOut, { description: 'The "Sources" block' }),
  faqs: t.Array(FaqPublicSchema),
  nmcNotices: t.Array(t.Object({ title: t.String(), url: t.String(), publishedAt: iso, severity: t.Union([t.Literal("ADVISORY"), t.Literal("WARNING")]), checkedAt: iso }), { description: "Active country-level NMC notices; college notices show on each college card" }),
  nmcAlert: t.Boolean(),
  liveCollegeCount: t.Integer(),
  fx: N(t.Object({ currency: t.String(), rateToInr: t.Number(), asOf: t.String({ format: "date" }) }), "Today's rate for the page's currency, null if none is set"),
  meta: t.Object({ disclaimer: t.Object({ key: t.String(), version: t.Integer(), text: t.String({ description: "Show on the page, exactly as written" }) }) }),
});

// ---- state counselling pages (7b) ----

const StepOut = t.Object({
  sort: t.Integer(),
  title: t.String(),
  description: N(t.String({ description: "Markdown" })),
  date: N(t.String({ format: "date" }), "null = not announced yet; show `dateNote` or \"date not announced yet\". Never guessed."),
  dateNote: N(t.String()),
});

export const StateCounsellingBody = t.Partial(
  t.Object({
    counsellingBodyId: N(uuid, "The state's own counselling body (see `/admin/counselling-bodies`) that runs the counselling"),
    seatsRule: md(2000, "Which seats this counselling fills."),
    whoCanApply: md(2000, "Who can apply (domicile and other rules)."),
    seoTitle: N(t.String({ maxLength: 70 })),
    seoDescription: N(t.String({ maxLength: 170 })),
    lastCheckedAt: N(dateInput, "When the page was last checked against its sources (not in the future)"),
    steps: t.Array(
      t.Object({
        title: t.String({ maxLength: 120 }),
        description: t.Optional(md(1000, "What the student does in this step.")),
        date: t.Optional(N(t.String({ format: "date" }), "Only from the official notice; leave empty until then")),
        dateNote: t.Optional(N(t.String({ maxLength: 160 }), 'Shown while there is no date, e.g. "After the MCC round 1 result"')),
      }),
      { maxItems: 15, description: "The complete list of steps in order; replaces the stored steps" },
    ),
    sources: t.Array(t.Object({ sourceId: uuid, checkedAt: dateInput }), { maxItems: 20, description: "Replaces the page's source list, in order" }),
  }),
  { description: "Send only what changes. `steps` and `sources` replace the stored lists." },
);

export const StateCounsellingAdminSchema = t.Object({
  state: t.Object({ id: uuid, slug: t.String(), name: t.String(), code: t.String(), isLive: t.Boolean() }),
  counselling: t.Object({
    status: t.Union([t.Literal("DRAFT"), t.Literal("PUBLISHED")], { description: "PUBLISHED pages show on the site once the state is live" }),
    publishedAt: N(iso),
    counsellingBody: N(t.Object({ id: uuid, code: t.String(), name: t.String(), website: N(t.String()) })),
    seatsRule: N(t.String()),
    whoCanApply: N(t.String()),
    seoTitle: N(t.String()),
    seoDescription: N(t.String()),
    lastCheckedAt: N(iso),
    updatedAt: N(iso),
    steps: t.Array(StepOut),
    sources: t.Array(t.Object({ sourceId: uuid, title: t.String(), publisher: N(t.String()), url: N(t.String()), checkedAt: iso })),
  }),
  missing: MissingSchema,
  faqs: t.Array(FaqAdminSchema),
});

export const StateListSchema = t.Object({
  items: t.Array(
    t.Object({
      slug: t.String(),
      name: t.String(),
      code: t.String(),
      isLive: t.Boolean(),
      hasPage: t.Boolean({ description: "true = `GET /counselling/states/{slug}` has a page to show" }),
      counsellingBody: N(t.Object({ code: t.String(), name: t.String() }), "Who runs the counselling (states with a page only)"),
      liveCollegeCount: t.Integer({ description: "Indian colleges in this state that are live on the site" }),
    }),
    { description: "States with a page first, then the rest, each in the staff's sort order" },
  ),
});

export const StatePageSchema = t.Object({
  state: t.Object({ slug: t.String(), name: t.String(), code: t.String() }),
  counselling: t.Object({
    counsellingBody: N(t.Object({ code: t.String(), name: t.String(), website: N(t.String()) }), "The authority that runs the counselling"),
    seatsRule: N(t.String({ description: "Markdown" })),
    whoCanApply: N(t.String({ description: "Markdown" })),
    seoTitle: N(t.String()),
    seoDescription: N(t.String()),
    lastCheckedAt: N(iso),
    publishedAt: N(iso),
    updatedAt: N(iso),
  }),
  steps: t.Array(StepOut),
  sources: t.Array(SourceOut),
  faqs: t.Array(FaqPublicSchema),
  liveCollegeCount: t.Integer({ description: "The college table comes from `GET /colleges?kind=INDIA&state={slug}`" }),
  closingRankYears: t.Array(t.Integer(), { description: "Years for which live colleges in this state have closing ranks (`GET /colleges/{slug}/closing-ranks`), newest first" }),
  meta: t.Object({ disclaimer: t.Object({ key: t.String(), version: t.Integer(), text: t.String({ description: "Show on the page, exactly as written" }) }) }),
});

// ---- guides and site pages (7c) ----

export const PageKindSchema = t.Union([t.Literal("ABOUT"), t.Literal("CONTACT"), t.Literal("LEGAL"), t.Literal("HOW_WE_CHECK"), t.Literal("GUIDE")], {
  description: "GUIDE = a NEET guide (shown at /neet/{slug}); the others are site pages (About, Contact, legal pages, How we check)",
});
const StatusSchema = t.Union([t.Literal("DRAFT"), t.Literal("PUBLISHED")]);

const pageFields = {
  slug: t.String({ minLength: 1, maxLength: 120, description: "Web address part, e.g. `aiq-or-state-quota`. Fixed once the page has been published." }),
  title: t.String({ minLength: 1, maxLength: 160 }),
  summary: md(300, "One or two lines for cards and search results (required to publish a guide)."),
  body: md(60000, "The page."),
  seoTitle: N(t.String({ maxLength: 70 })),
  seoDescription: N(t.String({ maxLength: 170 })),
  authorName: N(t.String({ maxLength: 120 })),
  reviewedBy: N(t.String({ maxLength: 120 })),
  lastCheckedAt: N(dateInput, "When the page was last checked against its sources (required to publish a guide)"),
  sort: t.Integer({ minimum: 0, maximum: 100_000, description: "Order in lists, lower first (default 1000)" }),
  sources: t.Array(t.Object({ sourceId: uuid, checkedAt: dateInput }), { maxItems: 20, description: "Replaces the page's source list, in order (a guide needs at least one to publish)" }),
};

export const CreatePageBody = t.Object(
  {
    kind: PageKindSchema,
    slug: pageFields.slug,
    title: pageFields.title,
    summary: t.Optional(pageFields.summary),
    body: t.Optional(pageFields.body),
    seoTitle: t.Optional(pageFields.seoTitle),
    seoDescription: t.Optional(pageFields.seoDescription),
    authorName: t.Optional(pageFields.authorName),
    reviewedBy: t.Optional(pageFields.reviewedBy),
    lastCheckedAt: t.Optional(pageFields.lastCheckedAt),
    sort: t.Optional(pageFields.sort),
    sources: t.Optional(pageFields.sources),
  },
  { description: "A new page starts as a draft" },
);

export const UpdatePageBody = t.Partial(t.Object(pageFields), { description: "Send only what changes. `sources` replaces the list." });

const PageSummary = {
  id: uuid, slug: t.String(), kind: PageKindSchema, status: StatusSchema, title: t.String(), summary: N(t.String()), sort: t.Integer(),
  lastCheckedAt: N(iso), publishedAt: N(iso), updatedAt: iso,
};

export const PageListAdminSchema = t.Object({ items: t.Array(t.Object(PageSummary)) });
export const PageAdminSchema = t.Object({
  page: t.Object({
    ...PageSummary,
    body: N(t.String()), seoTitle: N(t.String()), seoDescription: N(t.String()), authorName: N(t.String()), reviewedBy: N(t.String()),
    slugLocked: t.Boolean({ description: "true once the page has been published: the slug can no longer change" }),
    sources: t.Array(t.Object({ sourceId: uuid, title: t.String(), publisher: N(t.String()), url: N(t.String()), checkedAt: iso })),
  }),
  missing: MissingSchema,
  faqs: t.Array(FaqAdminSchema, { description: "Guides only (edit with `PUT /admin/faqs?scope=GUIDE&refId={id}`); empty for other pages" }),
});

const PublicPage = t.Object({
  slug: t.String(), kind: PageKindSchema, title: t.String(), summary: N(t.String()), body: t.String({ description: "Markdown; render with HTML switched off" }),
  seoTitle: N(t.String()), seoDescription: N(t.String()), authorName: N(t.String()), reviewedBy: N(t.String()),
  lastCheckedAt: N(iso), publishedAt: N(iso), updatedAt: iso, sources: t.Array(SourceOut),
});
export const PublicPageSchema = t.Object({ page: PublicPage });
export const PublicGuideSchema = t.Object({ guide: PublicPage, faqs: t.Array(FaqPublicSchema) });
export const GuideListSchema = t.Object({
  items: t.Array(t.Object({ slug: t.String(), title: t.String(), summary: t.String(), lastCheckedAt: N(iso), publishedAt: N(iso), updatedAt: iso }), { description: "Published guides in the staff's order" }),
});

// ---- navigation and sitemap (7d) ----

export const ExploreNavigationSchema = t.Object({
  countries: t.Array(
    t.Object({
      slug: t.String(), name: t.String(), isoCode: t.String(),
      hasPage: t.Boolean({ description: "true = the country page exists (`/countries/{slug}`); false = link to its college list instead" }),
      liveCollegeCount: t.Integer(),
      nmcAlert: t.Boolean({ description: "Show the red alert mark" }),
      colleges: t.Array(t.Object({ slug: t.String(), name: t.String(), shortName: N(t.String()) }), { description: "Up to 8 live colleges, A to Z, for the menu" }),
    }),
    { description: "LIVE countries that have a page or at least one live college, in the staff's order" },
  ),
  comingSoon: t.Array(t.Object({ slug: t.String(), name: t.String(), isoCode: t.String() }), { description: "Countries shown as \"coming soon\" (no links)" }),
  states: t.Array(
    t.Object({
      slug: t.String(), name: t.String(), code: t.String(),
      hasPage: t.Boolean({ description: "true = the counselling page exists (`/counselling/states/{slug}`)" }),
      liveCollegeCount: t.Integer(),
    }),
    { description: "States with a counselling page or at least one live college, in the staff's order" },
  ),
  guides: t.Array(t.Object({ slug: t.String(), title: t.String() }), { description: "Published guides in the staff's order" }),
  pages: t.Array(t.Object({ slug: t.String(), kind: PageKindSchema, title: t.String() }), { description: "Published site pages (About, Contact, legal, How we check), for the footer" }),
});

const SitemapEntry = t.Object({ slug: t.String(), updatedAt: iso });
export const SitemapSchema = t.Object({
  colleges: t.Array(SitemapEntry),
  countries: t.Array(SitemapEntry, { description: "Countries with a public page" }),
  states: t.Array(SitemapEntry, { description: "States with a public counselling page" }),
  guides: t.Array(SitemapEntry),
  pages: t.Array(t.Object({ slug: t.String(), kind: PageKindSchema, updatedAt: iso })),
  news: t.Array(SitemapEntry),
});
