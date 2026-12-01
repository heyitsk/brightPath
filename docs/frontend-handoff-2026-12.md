# Frontend handoff: backend changes in PRs #24–#32 and Phase 6 (enquiries)

API version went from **0.16.3** to **0.21.0**. PR #32 changed only deployment (website on the VPS, no Vercel), not the API. All changes add new things; nothing existing was removed or renamed, apart from the `/site/config` and homepage-admin additions listed below. The types are already regenerated in `frontend/src/api/schema.d.ts`, and `docs/openapi.json` has the full field descriptions (open it in `/openapi` on a running backend).

**Common rules for everything below**
- **Markdown text:** long text fields (country intro, guide bodies, FAQ answers, state rules, step descriptions) are **Markdown strings**. Render them with a Markdown renderer with **HTML switched off**. The backend already refuses HTML when staff save.
- **Admin access:**
  - admin reads are open to every staff role (COUNSELLOR too); writes need EDITOR or ADMIN
  - the featured lists need ADMIN
  - every write needs the `X-BP-Admin: 1` header, as before
- **Publishing:**
  - staff pages have a `status` of DRAFT or PUBLISHED
  - "Publish" is refused with **422** until the page is complete; `error.fields` lists what is missing (`path` = field, `message` = plain words)
  - the admin GET also returns `missing[]`, so a "ready to publish" checklist can be shown before clicking
  - a published page can't be saved incomplete; the save returns the same 422, and the fix is to unpublish first
- **Public pages:** a public page that is not published, or whose country or state is not live, returns **404**. Treat it as "page not found".
- **Disclaimers:** public responses that carry `meta.disclaimer` must show its `text` exactly as written.

---

## 1. Public site switch (#24, API 0.16.4)
`GET /site/config` → `site.publicLaunched` (boolean, **false** for now).
- **When false:** show a "coming soon" page on every **public** route and keep `/admin/*` working. The backend is going live for staff data entry first.
- **To launch:** an ADMIN turns it on with the existing settings page (key `site.publicLaunched`).

**Deployment note (changed 2026-12-01): the website is deployed on the same Hostinger VPS as the API, not on Vercel.**
- Website at `https://mbbspathfinder.com` (www redirects to it), API at `https://api.mbbspathfinder.com`, both behind one Caddy.
- The image is built by `deploy/frontend.Dockerfile` from `frontend/` with `bun run build`, and runs with `react-router-serve` on port 3000. Nothing in `frontend/` needs to change for this.
- `VITE_API_URL` is set at **build time** to `https://api.<domain>`. `API_URL` is set at run time to the internal address `http://api:4000`, so server-side loaders never leave the server.
- **One small change is needed before the public launch** (backend item D-236): forward the visitor's IP on server-side API calls. Details in section 7.

---

## 2. Closing ranks (#26, API 0.17.0)

### Public
- **`GET /colleges/{slug}/closing-ranks`**: Indian colleges only, 404 otherwise.
  - **Query filters (all optional):** `year`, `quota`, `category`, `round`, `pwd`.
  - **Returns:**
    - `years[]` (all years, newest first, not narrowed by the filters)
    - `rows[]`: year, `counsellingBody{code,name}`, `quota` + `quotaLabel`, `category` + `categoryLabel`, `isPwd`, `round`, `closingRank`, `closingScore?`, `stateRank?`, `seats?`, `source{title,url}`, `checkedAt`
    - `lastCheckedAt`, `definition` (one line to show above the table), `meta.disclaimer`
  - **`category` can be null** (a state-only category such as "MBC/DNC"). Always display `categoryLabel`; use `category` only for filtering.
  - `round` values: `ROUND_1`, `ROUND_2`, `ROUND_3`, `MOP_UP`, `STRAY`. `quota` values: `ALL_INDIA`, `STATE`, `MANAGEMENT`, `NRI`, `DEEMED`, `CENTRAL_INSTITUTE`, `ESIC`, `OTHER`; for `OTHER`, show `quotaLabel`.
- **`GET /colleges/{slug}`** has a new `closingRanksSummary`: `{latestYear, rowCount}` or null. Show the closing-rank section only when it isn't null.

### Admin (college edit screen + a new section)
- **Counselling bodies:** `GET /admin/counselling-bodies` (any staff); `POST`, `PATCH /{id}`, `DELETE /{id}` (EDITOR+). MCC and 8 states are seeded. A body that closing ranks use can't be deleted (409).
- **Closing ranks of a college:**
  - `GET /admin/colleges/{id}/closing-ranks` (any staff)
  - `POST /admin/colleges/{id}/closing-ranks`, `PATCH /admin/closing-ranks/{id}`, `DELETE /admin/closing-ranks/{id}`
  - **Source:** give `sourceId`, or `source: {url, title}` to add a new source on the fly.
  - **Warnings:** the response has `warnings[]` (saved, but worth a look). Show them after saving.
  - **Duplicates:** 409 for a duplicate row (same year, body, quota, category label, PwD and round).
- **Bulk upload:** the existing upload screen gets a third kind, **`CLOSING_RANKS`**. The template is at `GET /admin/imports/templates/CLOSING_RANKS`. Preview and save work exactly like fees.

---

## 3. Country pages, FAQs, featured items (#27, API 0.18.0)

### Public
- **`GET /countries`**: every country, LIVE first. Each has `slug`, `name`, `isoCode`, `status`, `nearIndia`, `typicalFlightFromDelhi`, `liveCollegeCount`, `hasPage`, `nmcAlert`. It replaces the sample destination lists on the home page.
- **`GET /countries/{slug}`** replaces `frontend/src/data/countries.ts` (`getCountry()`). Returns:
  - `country`
  - `content`: intro (md), whyStudy[], recognitionExplainer (md), recognitionRules[{strong,rest}], admissionSteps[], cautions[], costRows[], costNote, typicalFeeRange, courseLengthMonths, teachingLanguage, intakeMonths (1–12), winterLow, currency, heroImageUrl/Hint, writtenBy, reviewedBy, seoTitle/Description, lastCheckedAt, publishedAt, updatedAt
  - `sources[]`, `faqs[]`, `nmcNotices[]`, `nmcAlert`, `liveCollegeCount`
  - `fx` (`{currency, rateToInr, asOf}` or null)
  - `meta.disclaimer`

  The college list still comes from `GET /colleges?kind=ABROAD&country={slug}`.
- **`GET /faqs?scope=…&ref={slug}`**: published FAQs (`{question, answer(md)}`).
  - Site-wide scopes: `GLOBAL`, `RANK_PREDICTOR`, `COLLEGE_FINDER` (no `ref`).
  - Page scopes: `COUNTRY`, `STATE`, `GUIDE` (`ref` = the page slug).
- **`GET /site/config`** has a new `featured: { countries: [{slug,name,isoCode,liveCollegeCount}], colleges: [college card, same as GET /colleges items] }`. Both lists are empty until an admin picks items.

### Admin
- **Country page editor:**
  - `GET /admin/countries/{id}/content` (includes `missing[]` and `faqs[]`)
  - `PUT /admin/countries/{id}/content` (partial; lists replace; `sources: [{sourceId, checkedAt}]` replaces the source list)
  - `POST …/publish`, `POST …/unpublish`
  - To publish: intro, ≥1 whyStudy, recognitionExplainer, ≥1 source, lastCheckedAt.
- **FAQ editor (shared by all pages):** `GET /admin/faqs?scope=&refId=` and `PUT /admin/faqs?scope=&refId=` with `{items:[{question, answer, isPublished?}]}`. The PUT replaces the ordered list. `refId` = the country, state or guide **id**.
- **Homepage admin** (`GET/PATCH /admin/site/homepage`) has new `featuredCountries` and `featuredColleges`.
  - **PATCH:** send ordered slug arrays, at most 8 each.
  - **GET:** returns `[{slug, name, stale}]`. `stale: true` means the item is no longer live and is hidden on the site; show a warning next to it.

---

## 4. State counselling pages (#28, API 0.19.0)

### Public
- **`GET /counselling/states`**: every state, those with a page first. Each has `slug`, `name`, `code`, `isLive`, `hasPage`, `counsellingBody{code,name}|null`, `liveCollegeCount`.
- **`GET /counselling/states/{slug}`** replaces `frontend/src/data/states.ts` (`getStateCounselling()`). Returns:
  - `state`
  - `counselling`: counsellingBody{code,name,website} (this is the "runner"), seatsRule (md), whoCanApply (md), seo fields, lastCheckedAt, publishedAt, updatedAt
  - `steps[]`: sort, title, description (md), **`date` (null = not announced yet; show `dateNote` or "date not announced yet"; never guess)**, dateNote
  - `sources[]`, `faqs[]`, `liveCollegeCount`
  - `closingRankYears[]`: years with closing ranks; use them to offer closing ranks on the page
  - `meta.disclaimer`

  The college table still comes from `GET /colleges?kind=INDIA&state={slug}`.

### Admin
- **State page editor:**
  - `GET /admin/states/{id}/counselling`
  - `PUT /admin/states/{id}/counselling`: partial. `steps[]` and `sources[]` replace the stored lists. `counsellingBodyId` must be that state's own STATE body; filter `/admin/counselling-bodies` by the state.
  - `POST …/publish`, `POST …/unpublish`
  - To publish: body, seatsRule, whoCanApply, ≥1 step, ≥1 source, lastCheckedAt.
- FAQs: `scope=STATE&refId={stateId}`.

---

## 5. Guides and site pages (#29, API 0.20.0)

### Public
- **`GET /guides`**: published guide cards (`slug`, `title`, `summary`, dates) in the staff's order. It replaces `SAMPLE_GUIDES` in `frontend/src/data/home.ts`. A guide's page on the site is `/neet/{slug}`.
- **`GET /guides/{slug}`**: `{guide: {title, summary, body(md), author, reviewer, sources[], dates…}, faqs[]}`.
- **`GET /pages/{slug}`**: About, Contact, legal pages (privacy, terms, grievance officer) and How we check. Returns `{page: {…same shape…, kind}}`.

### Admin (new section "Pages & guides")
- **Endpoints:**
  - `GET /admin/pages?kind=&status=`, `GET /admin/pages/{id}`
  - `POST /admin/pages` (`kind`, `slug`, `title`, …)
  - `PATCH /admin/pages/{id}`, `POST …/publish`, `POST …/unpublish`, `DELETE /admin/pages/{id}`
- **Kinds:** `ABOUT`, `CONTACT`, `LEGAL`, `HOW_WE_CHECK`, `GUIDE`.
- **To publish:**
  - every page needs a body
  - a GUIDE also needs a summary, ≥1 source and lastCheckedAt
- **`slugLocked: true`** once a page has been published. Disable the slug field then; the backend refuses changes either way.
- DELETE works only for a never-published draft (409 otherwise: offer "Unpublish" instead).
- Guide FAQs: `scope=GUIDE&refId={pageId}`.

---

## 6. Menus and sitemap (#30, API 0.21.0)
- **`GET /navigation/explore`** replaces the workaround in `frontend/src/data/navigation.server.ts`, which builds counts from `/colleges` facets.
  - **Returns:**
    - `countries[]` (live countries with a page or live colleges): `slug`, `name`, `isoCode`, `hasPage`, `liveCollegeCount`, `nmcAlert`, `colleges[]` (up to 8, `{slug, name, shortName}`)
    - `comingSoon[]`
    - `states[]` (with a page or live colleges): `slug`, `name`, `code`, `hasPage`, `liveCollegeCount`
    - `guides[]` (`{slug, title}`) and `pages[]` (`{slug, kind, title}`), for the menu and footer
  - **Links:** labels and fixed links stay in the frontend. If a country has `hasPage: false`, link to its college list instead of `/mbbs-abroad/{slug}`.
- **`GET /sitemap`**: `{colleges, countries, states, guides, pages, news}`, each an array of `{slug, updatedAt}` (pages also have `kind`). Build `sitemap.xml` from it with the site's URL patterns.

---

## 7. Forward the visitor's IP on server-side calls (D-236, before the public launch)
**Why:** the API limits each visitor IP to 300 requests a minute. Browser calls (the admin) go through Caddy, which tells the API the real IP. But page loaders call the API from the website's own server (`http://api:4000`), so without this change the API sees **one IP (the website container) for every visitor**. On a busy day everyone would share one limit and start getting 429 errors.

**What to change** (only `src/api/client.server.ts` and the loaders that call it): Caddy puts the visitor's real IP in the `X-Forwarded-For` header of the request the website receives. Pass that header on to the API on every server-side call. For example:
```ts
// src/api/client.server.ts
export function forwardedHeaders(request: Request): HeadersInit {
  const ip = request.headers.get('x-forwarded-for')
  return ip ? { 'x-forwarded-for': ip } : {}
}

// in a loader
export async function loader({ request, params }: Route.LoaderArgs) {
  return unwrap(await api.GET('/countries/{slug}', { params: { path: { slug: params.slug } }, headers: forwardedHeaders(request) }))
}
```
(Or wrap `api` in a helper that takes `request`, so no loader can forget it.)

**Is it safe?** Yes. The API trusts `X-Forwarded-For` only because nobody else can reach it directly: its port is not open to the internet, and Caddy overwrites any `X-Forwarded-For` a visitor tries to send. **How to check:** after deploying, load a public page a few times and look at the API's `ratelimit-remaining` behaviour per visitor, or ask the backend owner to check the logs. Different visitors must no longer share one counter.

Not needed while `site.publicLaunched` is false (only staff use the site then).

---

## 8. Enquiry form (Phase 6a, API 0.22.0)
`POST /enquiries` connects "Talk to a counsellor" (`components/site/TalkToCounsellor.tsx`), the Contact page and, later, the Finder's unlock form. Counsellor alerts (Sheet + email) are sent in the background by the worker (Phase 6b); the form doesn't wait for them.

**Body:** `name`, `phone`, `city`, `consent` (the `ENQUIRY_CONSENT` checkbox), `source`, plus optional `message`, `pageUrl`, `context` and `website`.
- `source`: where the form is. One of `HEADER_CTA`, `CONTACT`, `PREDICTOR`, `COLLEGE_PAGE`, `COUNTRY_PAGE`, `STATE_PAGE`, `COMPARE`, `FINDER_UNLOCK`.
- `message`: Contact page only.
- `pageUrl`: the current path.
- `context`: what the student was doing. Fill in what you have:
  - from the predictor: `score`, `category`, `pwd`
  - `budgetInr`, `homeStateSlug`, `studyPreference`
  - `countrySlugs`, `collegeSlugs` (the college page being viewed, or the colleges being compared)
  - `searchText`
  - **Never send a rank**; the server works it out from the score.
- `phone` may be typed any usual way (`98765 43210`, `+91-98765-43210`); the server tidies it.

**Spam protection:**
- **Honeypot:** add a text input named `website`, hidden with CSS (off-screen, `tabindex="-1"`, `autocomplete="off"`, `aria-hidden="true"`). Do not use `type="hidden"`. Send whatever it contains; people leave it empty.
- **`Idempotency-Key` header:** make one random id when the form is shown (`crypto.randomUUID()`) and send it with every submit of that form, so a double-click or a retry stores one enquiry.

**Responses:**
- **201** (new) and **200** (we already had it): show the same "received" screen for both.
- **422**: `error.fields` lists every problem at once with `path` = `name`/`phone`/`city`/`consent`/`message`. Show each message under its field and `error.message` ("Please fix 2 things below.") at the top. The consent message is the one from the design: "Tick this box so we're allowed to call you."
- **429**: more than 5 forms an hour from one visitor. Say "Please wait a little and try again" (`Retry-After` gives the seconds).

**Unlock token:** the body has `unlockToken` and `unlockExpiresAt` (30 days). Keep them in `localStorage`. The College Finder (5c, not built yet) will read the token from the `X-Unlock-Token` header to show every result.

**Send it from the browser, not from a server action.** The 5-per-hour limit is per visitor IP. If the website's server sent the form without forwarding the visitor's IP (section 7), every student would share one limit of 5 an hour. Posting straight from the browser to `https://api.<domain>/enquiries` avoids this. CORS already allows the site's own address.

---

## 9. Enquiry admin screens (Phase 6c, API 0.24.0)
**Who:** COUNSELLOR and ADMIN. An EDITOR gets 403, so hide the Enquiries menu item for editors. Anonymising is ADMIN only. Every write needs the usual `X-BP-Admin: 1` header.

**Badges and the channel warning:** `GET /admin/enquiries/stats` returns:
- `new` and `newLast24h`, for the menu badge
- `byStatus`
- `failedDeliveries`, for a badge on the failed-deliveries screen
- `channels[]` (`{ channel, ready, reason }`). When a channel is not ready, show a banner with `reason`, for example "Email is not set up yet: RESEND_API_KEY is not set on the server." Enquiries still arrive; they're sent once the channel is set up.

**List:** `GET /admin/enquiries`, newest first, cursor paging (`limit`, `cursor`, `nextCursor`).
- **Filters:**
  - `status`: one tab per status; label the tabs with `counts`, which ignores the status filter.
  - `source`
  - `assignee`: `me` or `none`. "Assigned to me" and "Unassigned" are handy quick filters.
  - `from` / `to`: a date such as `2026-12-01` means that whole day, India time.
  - `isRepeat`, `deliveryFailed`
  - `q`: a name, or the last 4 or more digits of a phone. Fewer than 4 digits returns 422 on `q`.
- **Row:**
  - `name`, `phoneMasked` (`+91 98xxxxx210`), `city`, `source`, `status`, `assignedTo`
  - `rankSummary`: one line, show it as-is.
  - `isRepeat`: show a "Repeat" tag.
  - `anonymised`
  - `deliveries[]`: two small badges, Sheet and Email, coloured by `PENDING` / `SENT` / `FAILED`.

**Detail:** `GET /admin/enquiries/{id}`.
- The full `phone`: make it a `tel:` link and a WhatsApp link.
- `message`, `context` (score, category, budget, countries, colleges, search text), `pageUrl`, `consent`.
- `deliveries[]` with `attempts` and `lastError`.
- `notes[]`, newest first.
- `samePhone[]`: the student's other enquiries, linked.
- Opening the page is logged (`enquiry.view`), so don't prefetch details for every row in the list.

**Working an enquiry:**
- `PATCH /admin/enquiries/{id}` with `{ status }` and/or `{ assignedToId }` (`null` = nobody). Fill the assignee dropdown from the staff list. Assigning is for information only: every counsellor sees every enquiry.
- `POST /admin/enquiries/{id}/notes` with `{ body }` (1–2000 characters) returns 201 with the note. Notes cannot be edited or deleted, so say so near the box.
- Statuses: `NEW`, `CONTACTED`, `CALLBACK_SCHEDULED`, `CLOSED_WON`, `CLOSED_LOST`, `SPAM`.

**Failed deliveries:**
- `GET /admin/enquiry-deliveries` (default `status=FAILED`) lists each one with `lastError` and a link to its enquiry.
- "Send again" calls `POST /admin/enquiry-deliveries/{id}/retry`. A delivery that was already sent returns 409.
- "Send all again" calls `POST /admin/enquiry-deliveries/retry-failed`.
- `queued: false` means the queue was busy. Say it will go out within 10 minutes.

**Anonymise (ADMIN):** `POST /admin/enquiries/{id}/anonymise`.
- Show a confirm dialog: "This removes the student's name, phone, city, message and notes from **all their enquiries** (same phone number) and clears their row in the Google Sheet. It cannot be undone. Emails already sent stay in counsellors' inboxes."
- The answer has `anonymised` (how many enquiries) and `sheetRows.notQueued`. If `notQueued` is above 0, tell the admin to delete that row in the Sheet by hand.
- After this, the enquiry shows "Anonymised" and refuses new notes (409).

**News alert emails (Phase 6d, API 0.24.1):** a new setting `news.alertEmails` appears on the settings screen with no UI work. Optionally, on the news sources screen, add the hint "Get an email when a source breaks: add addresses in Settings → news.alertEmails".

Enquiries older than the setting `enquiry.retentionMonths` (default 24) are anonymised automatically every day. That setting already appears on the settings screen.

---

## Suggested frontend order
1. **Coming-soon switch** (`site.publicLaunched`): needed before the deploy.
2. **Admin screens staff will use first:** closing ranks (college edit + upload kind + counselling bodies), country page editor, state page editor, pages & guides, FAQ editor, featured lists on the homepage admin.
3. **Swap the sample data files for the real endpoints:** `countries.ts` → `/countries/{slug}`, `states.ts` → `/counselling/states/{slug}`, `home.ts` guides/destinations → `/guides` + `/countries` + `featured`, `navigation.server.ts` → `/navigation/explore`; then new routes `/neet/{slug}` and `/{about,contact,…}`, plus the closing-rank table on India college pages.
4. **`sitemap.xml`** from `/sitemap`.
5. **Before the public launch:** section 7 (forward the visitor's IP).
6. **Enquiry form** (section 8): connect "Talk to a counsellor" and the Contact page.
7. **Enquiry admin screens** (section 9): list, detail with notes, failed deliveries, anonymise.

## Not built yet (don't build UI for these)
- **College Finder and Compare** (5a/5c): wait for real college data.
