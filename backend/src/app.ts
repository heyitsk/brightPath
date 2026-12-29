import { cors } from "@elysiajs/cors";
import { openapi } from "@elysiajs/openapi";
import { Elysia } from "elysia";
import { env } from "./config/env";
import { ErrorEnvelope } from "./lib/errors";
import { emptyQueryAsAbsent } from "./plugins/empty-query";
import { errorHandler, provideRouteTable } from "./plugins/error-handler";
import { rateLimit } from "./plugins/rate-limit";
import { requestId } from "./plugins/request-id";
import { requestLogger } from "./plugins/request-logger";
import { securityHeaders } from "./plugins/security-headers";
import { auditAdminRoutes } from "./modules/audit/audit.admin.routes";
import { collegeAdminRoutes } from "./modules/college/college.admin.routes";
import { counsellingAdminRoutes, counsellingReadRoutes } from "./modules/counselling/counselling.admin.routes";
import { contentAdminRoutes, contentPublicRoutes, contentReadRoutes } from "./modules/content/content.routes";
import { fxAdminRoutes } from "./modules/fx/fx.admin.routes";
import { importsAdminRoutes } from "./modules/imports/imports.admin.routes";
import { newsAdminRoutes, newsSourceReadRoutes } from "./modules/news/news.admin.routes";
import { newsPublicRoutes } from "./modules/news/news.public.routes";
import { newsReviewRoutes } from "./modules/news/news.review.routes";
import { collegePublicRoutes } from "./modules/college/college.public.routes";
import { authRoutes } from "./modules/auth/auth.routes";
import { geographyAdminRoutes, statesReadRoutes } from "./modules/reference/geography.admin.routes";
import { provenanceAdminRoutes } from "./modules/reference/provenance.admin.routes";
import { enquiryRoutes } from "./modules/enquiry/enquiry.routes";
import { otpRoutes } from "./modules/enquiry/otp/otp.routes";
import { compareRoutes } from "./modules/compare/compare.routes";
import { finderRoutes } from "./modules/finder/finder.routes";
import { enquiryAdminRoutes, enquiryAnonymiseRoutes } from "./modules/enquiry/enquiry.admin.routes";
import { healthRoutes } from "./modules/health/health.routes";
import { neetAdminRoutes } from "./modules/neet/neet.admin.routes";
import { neetRoutes } from "./modules/neet/neet.routes";
import { siteAdminRoutes } from "./modules/site/site.admin.routes";
import { siteRoutes } from "./modules/site/site.routes";
import { staffAdminRoutes } from "./modules/staff/staff.admin.routes";

export const API_VERSION = "0.35.0";

// The app is built here and started in index.ts, so scripts (e.g. OpenAPI export) and tests
// can import it without opening a port.
//
// Order matters in Elysia: a hook only applies to routes registered AFTER it. So: infra
// plugins first, then /health and the docs (never rate limited), then the default rate
// limit, then every feature module.
export const app = new Elysia()
  .use(requestId)
  .use(securityHeaders)
  .use(requestLogger)
  .use(errorHandler)
  .use(emptyQueryAsAbsent)
  .use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true, // staff session cookie
      allowedHeaders: ["content-type", "x-bp-admin", "x-request-id", "idempotency-key", "x-unlock-token", "x-phone-proof", "if-none-match"],
      exposeHeaders: ["x-request-id", "etag", "retry-after", "ratelimit-limit", "ratelimit-remaining", "ratelimit-reset"],
    }),
  )
  .use(
    openapi({
      path: "/openapi", // interactive docs UI; raw spec at /openapi/json
      documentation: {
        info: {
          title: "BrightPath API",
          version: API_VERSION,
          description:
            "Backend API for BrightPath: NEET rank predictor, college finder and student enquiries.\n\n" +
            "This spec is the contract for the frontend. Every route documents its summary, parameters, " +
            "request body and responses. Exported to `docs/openapi.json` via `bun run openapi:export`.\n\n" +
            "**Errors.** Every non-2xx response uses one body shape, `{ error: { code, message, fields?, requestId } }`. " +
            "`fields` lists per-field problems for form validation (HTTP 422). `requestId` matches the `X-Request-Id` header.\n\n" +
            "**Empty query values.** A query parameter sent with an empty value (`?limit=`) is treated as not provided.\n\n" +
            "**Rate limits.** Public routes are limited per IP. When exceeded the API answers 429 with a `Retry-After` header.\n\n" +
            "**Staff auth.** `/admin/*` routes need a staff session: `POST /admin/auth/login` sets an httpOnly `bp_session` cookie; send requests with credentials. " +
            "Writes must also send `X-BP-Admin: 1`. Roles: ADMIN (everything), EDITOR (content and data), COUNSELLOR (enquiries). 401 = not logged in, 403 = not allowed.\n\n" +
            "**Changelog.** 0.35.0 (D-300): phone codes for the College Finder's unlock form, off until an admin turns on `finder.phoneOtp`. New `POST /enquiries/otp/send` and `/verify`; `GET /site/config` has `finder.phoneOtp`; `POST /enquiries` takes the `X-Phone-Proof` header, `city` is optional in the schema (still required on every other form) and `unlockToken`/`unlockExpiresAt` can be null while codes are in force. Admin: `phoneVerified` in the enquiry list, `phoneVerifiedAt` in the detail, `phoneOtp` in the stats. New enquiry source `FINDER` for the call-back form on the Finder page; `FINDER_UNLOCK` is now only the unlock form. 0.34.1 (D-299): in the College Finder, `ownership: [\"PRIVATE\"]` (and \"private\" in the search box) now includes trust-run colleges. 0.34.0 (D-298): `POST /finder/search` takes each counselling list (body, quota, category) in its own latest year, so results can be from different years: show `compared.year`, not `india.closingRankYear`, beside a closing rank. A score search now works when the closing-rank year has no NTA score counts (it uses the newest year that has them); results from another year carry the reason `NEET_YEAR_DIFFERS`. 0.33.0 (D-297): in `GET /colleges`, `facets.ownership` and `facets.totalFeeInr` now follow `kind`, so `?kind=INDIA` no longer counts foreign colleges there; without `kind` nothing changes. 0.32.0 (D-296): the COLLEGES upload and its template take six more optional columns for foreign colleges, so one file can carry everything they need before Mark ready: WDOMS listing, WDOMS checked on, Course length meets NMC 2021, Taught in English for NMC 2021, Internship meets NMC 2021, NMC 2021 checked on. 0.31.0 (D-295): mark all complete drafts ready at once. `GET /admin/colleges/bulk-ready` lists the drafts with nothing missing and counts the incomplete ones; `POST /admin/colleges/bulk-ready` with `{ expectedCount }` makes them live in one step (409 and no change if the list has changed since). 0.30.0 (D-294): the COLLEGES upload and its template take five more optional columns, so one file can carry everything an Indian college needs before Mark ready: Description, NMC recognised (Yes or No), NMC checked on, Source link, Source checked on. The link is added to Sources if new and linked to the college; stored details and sources are kept as before. The commit result adds `sourcesLinked`. 0.29.0 (breaking, D-293): a college now has ONE whole-course fee instead of a fee row per year. Admin: `totalFee`, `feeCurrency`, `feeCheckedAt` are fields of `POST/PATCH /admin/colleges` and of the college detail (with `feeRateToInr`); `PUT/DELETE /admin/colleges/{id}/fees/{year}`, `fees[]`, `readiness.feeYearsRequired/feeYearsFilled` are gone; readiness paths are now `totalFee` / `feeCurrency`. Imports: the FEES upload kind is retired (old FEES batches stay listed); the COLLEGES upload takes optional columns Total fee, Fee currency (default INR for India), Fee checked on, and a fee in the file replaces the stored one; commit result adds `feesSet`. Public: college page `fees[]` + `feeRatesAsOf` replaced by `fee { total, currency, rateToInr, totalInr, rateAsOf, checkedAt }` (null when unknown); cards lose `firstYearFeeInr`; Compare loses the `year1TuitionInr` and `year1HostelInr` rows. `totalCourseFeeInr`, budget filters and fee sorting are unchanged. 0.28.1: closing ranks: the quota label is now part of the row key for quota `OTHER`, so two \"other\" lists at one college (Andhra Pradesh B1 open to all India and B2 AP local) are two rows, in the admin API and in bulk upload; the same label (any case or spacing) is still a repeat. A row of any other quota is unchanged. No route or response change. 0.28.0: Compare (Phase 5a). `GET /compare?slugs=a,b,c&category=`: a side-by-side table of 2 or 3 colleges (Indian and foreign can be mixed; ready colleges and BASIC Indian ones). `colleges` are the columns and `rows` the lines (fees, course, recognition, admission), each with one value per college, a unit and a `differs` flag so \"Show only what's different\" needs no logic on the website. Two closing-rank rows (All-India / deemed quota and state quota) use the Finder's rule for the newest year, for `category` (default GENERAL). `notFound` lists slugs without a public page; fewer than 2 found is 404, 2 to 3 different slugs are required (422). No migration. 0.27.0: College Finder, Indian colleges (Phase 5c). `POST /finder/search`: from a NEET score (or rank), category, PwD and home state, the colleges the student can likely get from past closing ranks (rounds 1-3), as LIKELY / CLOSE / STRETCH with the closing rank compared and plain-words reasons; filters for budget, ownership, states and a plain-words search box; the first `finder.freeResultsPerGroup` results are free and the rest need the `X-Unlock-Token` from `POST /enquiries`. `GET /finder/parse?q=`: what the search box understood, as chips. BASIC colleges: an Indian college with a name, place, ownership and closing ranks now has its page (`GET /colleges/{slug}` with `detailLevel: BASIC`, `indexable: false`) and closing ranks before staff have checked its details; it is not listed in the directory, sitemap or menus. `GET /colleges/{slug}` gains `detailLevel` and `indexable`. New setting `finder.privateStateQuotaOpenStates` (default UP). 0.26.0: closing ranks gain the category `OPEN` (the seat has no category and is open to every student, as for deemed and private seats; a row with an empty category in an upload is saved as `OPEN` with the label \"Open to all\") and the round `SPECIAL_STRAY` (MCC's special stray vacancy round, after the stray round). In uploads the Category column is now optional. 0.25.0: `GET /admin/staff-options` (COUNSELLOR and ADMIN): active staff as `{ id, name, role }`, by name, for the enquiry assignee dropdown (the full staff list `/admin/users` stays ADMIN only). The enquiry `source` gains `HOME` for the form on the home page (it was sent as `HEADER_CTA`). 0.24.1: news alert emails (Phase 6d). New setting `news.alertEmails` (empty = off): those addresses get an email when a news source turns broken and when it works again, and a summary every day at 9:00 India time of notices waiting for review and sources needing attention (none when both are 0). No route changes. 0.24.0: enquiries, step 3 (Phase 6c): the admin enquiry screens. `GET /admin/enquiries` (filters: status, source, assignee me/none, dates, repeats, failed delivery, name or last digits of the phone; masked phone; counts per status), `GET /admin/enquiries/{id}` (full details, audited), `PATCH /admin/enquiries/{id}` (status, assignee), `POST /admin/enquiries/{id}/notes`, `GET /admin/enquiries/stats` (badges, channel set-up), `GET /admin/enquiry-deliveries`, `POST /admin/enquiry-deliveries/{id}/retry` and `/retry-failed`: COUNSELLOR and ADMIN. `POST /admin/enquiries/{id}/anonymise` (ADMIN): anonymises every enquiry from that phone and clears its Sheet row. Enquiries older than the setting `enquiry.retentionMonths` (24) are anonymised daily. 0.23.0: enquiries, step 2 (Phase 6b). No route changes: each enquiry is now delivered by the worker to the counsellors' Google Sheet and as an alert email (Resend), each channel retried on its own; a channel that is not set up yet keeps its enquiries waiting and sends them once it is. 0.22.0: enquiries, step 1 (Phase 6a). `POST /enquiries` saves a student's request for a call (name, Indian mobile, city, consent, where on the site it came from, and what they were looking at); every form problem comes back at once in `error.fields`; the rank is worked out on the server from the score; a double-click, the same phone within 10 minutes or more than 3 a day returns the existing enquiry (200); at most 5 per hour per visitor. The answer carries an `unlockToken` for the College Finder (30 days). Delivery to Google Sheets and email follows in the next step. 0.21.0: menus and sitemap (Phase 7d, Phase 7 complete). `GET /navigation/explore`: the data parts of the menus and footer (live countries with page flag, college count, NMC alert and up to 8 live colleges; coming-soon countries; states with a page or live colleges; published guides and site pages); labels and fixed links stay in the frontend. `GET /sitemap`: slug and last-changed time of every public college, country page, state page, guide, site page and news item. 0.20.0: NEET guides and site pages (Phase 7c). Public `GET /guides` (published guide cards), `GET /guides/{slug}` (guide with sources, check date and FAQs) and `GET /pages/{slug}` (About, Contact, legal, How we check). Admin `/admin/pages` (create, edit, publish, unpublish, delete a never-published draft): a guide needs a summary, a source and a check date to publish; every page needs its body; the slug is fixed once published. Guide FAQs via `/admin/faqs?scope=GUIDE`. 0.19.0: state counselling pages (Phase 7b). Public `GET /counselling/states` (every state, those with a page first, with who runs the counselling and live-college count) and `GET /counselling/states/{slug}` (who runs it, seats rule, who can apply, steps whose dates stay null until the official notice, sources, FAQs, live-college count, `closingRankYears`, disclaimer; only for live states with a published page). Admin `/admin/states/{id}/counselling` (save, publish with a completeness check, unpublish); the runner must be the state's own counselling body. `GET /faqs?scope=STATE` now answers only for a published page. 0.18.0: country pages and FAQs (Phase 7a). Public `GET /countries` (every country with live-college count, page flag and NMC alert flag) and `GET /countries/{slug}` (the staff-written page: Markdown text, costs, rules, sources, FAQs, NMC notices, exchange rate, disclaimer; only for LIVE countries with a published page), and `GET /faqs?scope=&ref=` (FAQs by page slug). Admin `/admin/countries/{id}/content` (save, publish with a completeness check, unpublish) and `/admin/faqs` (replace one page's ordered list). Long text is Markdown; HTML is refused. Homepage admin gains `featuredCountries` and `featuredColleges`; `GET /site/config` gains `featured` (country cards and college cards, only items still live). 0.17.0: closing ranks (Phase 5b). Counselling bodies under `/admin/counselling-bodies` (MCC and the 8 starting states seeded; any staff reads, EDITOR or ADMIN writes). Closing ranks per Indian college: `GET/POST /admin/colleges/{id}/closing-ranks`, `PATCH/DELETE /admin/closing-ranks/{id}` (any staff reads); each row has the closing All-India Rank (required), a source, and the 5 national categories plus the list's own category label. Bulk upload with `?kind=CLOSING_RANKS` and a template. Public `GET /colleges/{slug}/closing-ranks` (ready Indian colleges) with the disclaimer, and `closingRanksSummary` on `GET /colleges/{slug}`. 0.16.4: `GET /site/config` has a new `site.publicLaunched` (false by default): while it is false the website should show a coming-soon page on public pages and keep the staff admin working; an admin turns it on with the setting `site.publicLaunched`. 0.16.3: `GET /colleges/{slug}` now returns `india.serviceBond` as `{ years: 0, penaltyInr: null }` when the college has no service bond, and still `null` when the bond is not recorded; `GET /site/config` has a new `company` object with `legalName` and `registrationDetails` for the footer (null until an admin sets the settings `company.legalName` and `company.registrationDetails`). 0.16.2: `GET /admin/states` and `GET /admin/news/sources` are now open to every staff role, so counsellors can filter by state and source; a COUNSELLOR gets a slim source row (`id`, `slug`, `name`, `state`, `kind`, `isActive`, `status`) and in that response the other source fields are absent, so they are now optional in the schema. Everything that writes, and the by-id routes, still need EDITOR or ADMIN. 0.16.1: public news items (`GET /news`, `GET /news/{slug}`) now carry `firstSeenAt`, the date BrightPath first found the notice; use it as the \"added on\" date when the site gave no date (`dateBasis` FIRST_SEEN). `publishedAt` is still when staff published it. 0.16.0: news sources can now be of kind `JSON_LIST` (a JSON address that lists notices, read with `itemsPath`, `titlePath` and an address setting) and HTML pages can use `postbackLinks`; `HTML_JS` now means a page that cannot be read (it needs a browser, or is closed to our bot) and cannot be switched on. West Bengal, Gujarat, UP and Rajasthan are now read; MCC, Assam, MP, Mizoram and Punjab stay off with a stated reason. 0.15.0: news review and the public News page. Staff (any role) review fetched notices with `/admin/news/items`: filter by status, state, source, category and search; edit the wording; write a summary; publish, reject, unpublish, restore, or reject/restore many at once. Published notices appear on the public `GET /news` (filters, facets, pinned first) and `GET /news/{slug}`, each linking to the official notice with its source, date and the date staff checked it. 0.14.0: news relevance: fetched notices are scored by keyword rules and the ones that are not about MBBS or NEET UG counselling (PG, AYUSH, nursing, other courses, recruitment, university exams) go to a Filtered tab instead of the review queue, each with the rules that fired; new `POST /admin/news/relevance/test`, `POST /admin/news/rescore`, `GET /admin/news/stats` (open to all staff); a notice with the same title as an earlier one is flagged as a repeat; a source turning broken or recovering is written to the audit log; new setting `news.relevanceThreshold`. 0.13.0: news sources of kind `HTML_LIST` can now be read: ordinary web pages, using per-site settings in `config` (where the notices are, where titles and dates are). 20 official sites are set up and switched on; `POST /admin/news/sources/{id}/test` shows what a site would yield. A page whose layout has changed is reported as a failed run so the source's health shows it. Pages filled in by JavaScript are `HTML_JS` and still cannot be switched on. 0.12.0: news tool, step 1 (`/admin/news/sources`): the list of official sites watched for admission notices, with health, a test button that shows what would be found without storing anything, fetch-now, and run history. Sources are read from RSS feeds and WordPress APIs for now; HTML pages follow. Notice review and the public news page come in later steps. 0.11.0: college cards (`GET /colleges`, and `nearby` on a college page) now carry `firstYearFeeInr` and `mbbsSeats`; uploads carry `createdByName`; the upload preview has `warningsCount` and a `?warnings=true` filter. 0.10.0: homepage hero text and announcement strip, editable by an admin (`GET`/`PATCH /admin/site/homepage`, also available as ordinary settings) and returned by `GET /site/config` as `hero` and `announcement` (the strip only while it is switched on and inside its optional start/end time). 0.9.0: public college directory and pages (`GET /colleges`, `GET /colleges/{slug}`): ready colleges only (a foreign college once its country is live), with filters, sorting, paging and filter facets; one page shape with an India and an abroad variant. 0.8.0: bulk upload (`/admin/imports`): upload an Excel or CSV file of colleges or of fees, get a row-by-row preview, then save it in one step or discard it. CSV templates at `/admin/imports/templates/{kind}`. 0.7.0: exchange rates (`/admin/fx-rates`): one rate per currency, set singly or in bulk; changing a rate recalculates the rupee total of every college using that currency in the same step; a change of more than 20% needs `confirmLargeChange`; a rate cannot be removed while a live college uses it. 0.6.0: college catalogue admin (`/admin/colleges`): create colleges as drafts, edit details, inline fee table (one row per course year, `PUT /admin/colleges/{id}/fees/{year}`), source links, FAQs, and the status actions Mark ready / Move to draft / Archive. Mark ready is refused with 422 and a list of every missing detail until the college is complete; a live college cannot be edited into an incomplete state. NMC notices can now be college-level (`scope` COLLEGE + `collegeId`). 0.5.2: validation errors now name the right field for out-of-range numbers (was `(body)`; unnamed cases are `(request)`) and say what is allowed (\"Enter a whole number from -180 to 720.\") instead of \"Expected union value\"; `GET /neet/rank` answers 404 with error code `NOT_PUBLISHED_YET` while no year is published (a year that is not available is still 422 on `year`). 0.5.1: a locked staff account now answers 429 with error code `ACCOUNT_LOCKED` (was `RATE_LIMITED`); a refused setting value now explains what is allowed. 0.5.0: NEET rank predictor (`GET /neet/rank`, `GET /neet/data-sources`) and NEET data admin (years, cut-offs, score-count upload, preview, publish). 0.4.0: reference data admin (states, countries, sources, NMC notices). 0.3.1: blank query parameters are treated as not provided. 0.3.0: staff login/roles, staff management, site settings, versioned disclaimers, audit log, `GET /site/config`. " +
            "0.2.0: foundation (error envelope, request ids, rate limiting, security headers).",
        },
        tags: [
          { name: "Health", description: "Service and dependency health" },
          { name: "Site", description: "Public site-wide configuration" },
          { name: "NEET", description: "NEET (UG) rank predictor and the data it uses" },
          { name: "Colleges", description: "Public college directory (colleges staff have marked ready) and college pages (also BASIC Indian colleges whose details are still being checked)" },
          { name: "Compare", description: "Side-by-side comparison of 2 or 3 colleges, with the rows that differ marked" },
          { name: "Finder", description: "College Finder: colleges a student is likely to get, from past closing ranks (Indian colleges for now)" },
          { name: "Countries", description: "Study-abroad countries and their pages, written and checked by staff" },
          { name: "Counselling", description: "State counselling pages written and checked by staff" },
          { name: "Navigation", description: "Data for the site menus and footer" },
          { name: "Content", description: "NEET guides, site pages (About, Contact, legal) and FAQs, written by staff" },
          { name: "Enquiries", description: "Students asking a counsellor to call them back" },
          { name: "News", description: "Admission and counselling notices from official sites, checked and published by staff" },
          { name: "Admin · Auth", description: "Staff login, logout, current user, change password" },
          { name: "Admin · Staff", description: "Staff accounts and roles (ADMIN only)" },
          { name: "Admin · Site", description: "Site settings and disclaimer texts (ADMIN only)" },
          { name: "Admin · Audit", description: "Audit log of staff changes (ADMIN only)" },
          { name: "Admin · Reference", description: "States, countries, official sources and NMC notices (EDITOR or ADMIN)" },
          { name: "Admin · Colleges", description: "Colleges: drafts, Mark ready, total fee, sources, FAQs, closing ranks (EDITOR or ADMIN; reading closing ranks is open to all staff)" },
          { name: "Admin · Content", description: "Country pages, state counselling pages, guides, site pages and FAQs; read by any staff, written by EDITOR or ADMIN" },
          { name: "Admin · Counselling", description: "Counselling bodies (MCC and the states) that closing ranks cite; read by any staff, written by EDITOR or ADMIN" },
          { name: "Admin · Exchange rates", description: "Currency to rupee rates; changing one re-prices every college using it (EDITOR or ADMIN)" },
          { name: "Admin · Imports", description: "Bulk upload of colleges (with their total fee) and closing ranks from Excel/CSV, with a preview before saving (EDITOR or ADMIN)" },
          { name: "Admin · NEET", description: "NEET years, cut-offs, score-count upload, preview and publish (EDITOR or ADMIN)" },
          { name: "Admin · News", description: "Official sites watched for admission notices: sources, health, test and fetch-now (EDITOR or ADMIN)" },
        ],
        components: { schemas: { ErrorEnvelope } },
      },
    }),
  )
  .use(healthRoutes)
  .use(rateLimit({ name: "default", limit: env.RATE_LIMIT_DEFAULT_PER_MIN, windowSec: 60, scope: "global" }))
  // ---- feature modules: one `.use(...)` per phase, below the default rate limit ----
  .use(siteRoutes)
  .use(neetRoutes)
  .use(collegePublicRoutes)
  .use(contentPublicRoutes)
  .use(newsPublicRoutes)
  .use(enquiryRoutes)
  .use(otpRoutes)
  .use(finderRoutes)
  .use(compareRoutes)
  .use(authRoutes)
  .use(staffAdminRoutes)
  .use(siteAdminRoutes)
  .use(auditAdminRoutes)
  .use(statesReadRoutes)
  .use(geographyAdminRoutes)
  .use(provenanceAdminRoutes)
  .use(neetAdminRoutes)
  .use(counsellingReadRoutes)
  .use(collegeAdminRoutes)
  .use(counsellingAdminRoutes)
  .use(contentReadRoutes)
  .use(contentAdminRoutes)
  .use(fxAdminRoutes)
  .use(importsAdminRoutes)
  .use(newsSourceReadRoutes)
  .use(newsAdminRoutes)
  .use(newsReviewRoutes)
  .use(enquiryAdminRoutes)
  .use(enquiryAnonymiseRoutes);

provideRouteTable(() => app.routes as never);

export type App = typeof app;
