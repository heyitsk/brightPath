# Frontend handoff: backend changes in PRs #24–#37 (Phases 5b, 7 and 6), the enquiry follow-ups (API 0.25.0), the real closing-rank data (API 0.26.0), the College Finder (API 0.27.0) and Compare (API 0.28.0)

*Last updated 2026-12-13 (sections 12 and 14).* API version went from **0.16.3** to **0.28.0** (0.25.0 = section 11, the follow-ups asked for after the enquiry screens; 0.26.0 = section 12, two new closing-rank values and the first real data; 0.27.0 = section 13, the College Finder and BASIC college pages; 0.28.0 = section 14, Compare). PR #32 changed only deployment (website on the VPS, no Vercel), not the API. PRs #34–#37 are Phase 6 (enquiries and alert emails). All changes add new things; nothing existing was removed or renamed, apart from the `/site/config` and homepage-admin additions listed below. The types are already regenerated in `frontend/src/api/schema.d.ts`, and `docs/openapi.json` has the full field descriptions (open it in `/openapi` on a running backend).

**Common rules for everything below**
- **Markdown text:** long text fields (country intro, guide bodies, FAQ answers, state rules, step descriptions) are **Markdown strings**. Render them with a Markdown renderer with **HTML switched off**. The backend already refuses HTML when staff save.
- **Admin access:**
  - admin reads are open to every staff role (COUNSELLOR too); writes need EDITOR or ADMIN
  - the featured lists need ADMIN
  - **exception, the enquiry screens (section 9):** only COUNSELLOR and ADMIN. An EDITOR gets 403 on every `/admin/enquiries*` and `/admin/enquiry-deliveries*` route, so hide that menu for editors
  - every write needs the `X-BP-Admin: 1` header, as before
- **Publishing:**
  - staff pages have a `status` of DRAFT or PUBLISHED
  - "Publish" is refused with **422** until the page is complete; `error.fields` lists what is missing (`path` = field, `message` = plain words)
  - the admin GET also returns `missing[]`, so a "ready to publish" checklist can be shown before clicking
  - a published page can't be saved incomplete; the save returns the same 422, and the fix is to unpublish first
- **Public pages:** a public page that is not published, or whose country or state is not live, returns **404**. Treat it as "page not found".
- **Disclaimers:** public responses that carry `meta.disclaimer` must show its `text` exactly as written.

---

## Where the project stands (2026-12-12): read this first

**Backend: everything that can be built is built, now including the College Finder for Indian colleges (section 13) and Compare (section 14).** What's left in the backend (the abroad half of the Finder) waits on real foreign-college data. For the frontend this means:

| Area | Backend | What the frontend should do |
|---|---|---|
| Coming-soon switch, admin login | Ready | **Build first.** The site goes on the VPS for staff data entry soon, with public pages hidden |
| College, fee, closing-rank, country, state, guide and page admin; bulk upload | Ready | Build next: staff use these for weeks before launch |
| Public pages (colleges, countries, states, guides, news, menus, sitemap) | Ready | Swap the sample data for the real endpoints |
| NEET Rank Predictor | Ready; 2024–2026 data is loaded and published on the development database | Connect it. Keep a friendly "coming soon" state for **404 `NOT_PUBLISHED_YET`** (what the API answers on a server where no year is published yet) |
| Enquiry form | Ready (section 8) | Connect it |
| Enquiry admin | Ready (section 9) | Build the screens |
| Enquiry emails and Google Sheet | Built, **not switched on**: the client's Resend and Google accounts don't exist yet | Nothing extra. Enquiries are saved and wait, then go out once the accounts are added. `GET /admin/enquiries/stats` → `channels[]` says which channel isn't set up; show it as a banner |
| News alert emails | Built, off until Resend is set up and `news.alertEmails` has addresses | No UI needed (section 10) |
| College Finder (India) | **Built** (section 13): 151 real Indian colleges with 2026 closing ranks | **Build next**: the Finder page and the BASIC variant of the college page |
| Compare | **Built** (section 14, API 0.28.0; on live once its PR is merged and deployed, until then use your local backend) | Build the Compare page |
| Turnstile / CAPTCHA | Not built (off by decision Q-2) | Don't add one; the honeypot (section 8) is the spam check |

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
  - **`category` can be null** (a state-only category such as "MBC/DNC"). Always display `categoryLabel`; use `category` only for filtering. Since 0.26.0 it can also be `OPEN` (label "Open to all"): see section 12.
  - `round` values: `ROUND_1`, `ROUND_2`, `ROUND_3`, `MOP_UP`, `STRAY`, `SPECIAL_STRAY` (0.26.0). `quota` values: `ALL_INDIA`, `STATE`, `MANAGEMENT`, `NRI`, `DEEMED`, `CENTRAL_INSTITUTE`, `ESIC`, `OTHER`; for `OTHER`, show `quotaLabel`.
- **`GET /colleges/{slug}`** has a new `closingRanksSummary`: `{latestYear, rowCount}` or null. Show the closing-rank section only when it isn't null.

### Admin (college edit screen + a new section)
- **Counselling bodies:** `GET /admin/counselling-bodies` (any staff); `POST`, `PATCH /{id}`, `DELETE /{id}` (EDITOR+). MCC and 8 states are seeded. A body that closing ranks use can't be deleted (409).
- **Closing ranks of a college:**
  - `GET /admin/colleges/{id}/closing-ranks` (any staff)
  - `POST /admin/colleges/{id}/closing-ranks`, `PATCH /admin/closing-ranks/{id}`, `DELETE /admin/closing-ranks/{id}`
  - **Source:** give `sourceId`, or `source: {url, title}` to add a new source on the fly.
  - **Warnings:** the response has `warnings[]` (saved, but worth a look). Show them after saving.
  - **Duplicates:** 409 for a duplicate row (same year, body, quota, category label, PwD and round).
- **Bulk upload:** the existing upload screen gets a third kind, **`CLOSING_RANKS`**. The template is at `GET /admin/imports/templates/CLOSING_RANKS`. Preview and save work exactly like colleges. (The separate FEES kind is retired since API 0.29.0: the fee is the "Total fee" + "Fee currency" columns of the college upload, D-293.)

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
- `source`: where the form is. One of `HOME` (the form on the home page, new in 0.25.0), `HEADER_CTA` (the "Talk to a counsellor" button in the header), `CONTACT`, `PREDICTOR`, `COLLEGE_PAGE`, `COUNTRY_PAGE`, `STATE_PAGE`, `COMPARE`, `FINDER_UNLOCK` (the unlock form only), `FINDER` (the call-back form on the Finder page, API 0.35.0).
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

**Unlock token:** the body has `unlockToken` and `unlockExpiresAt` (30 days). Keep them in `localStorage`. The College Finder reads it from the `X-Unlock-Token` header to show every result (section 13).

**While phone codes are on (API 0.35.0, D-300; `finder.phoneOtp` in `GET /site/config`):** `unlockToken` and `unlockExpiresAt` are `null` for every form except the Finder's unlock form with a confirmed number. Don't overwrite a kept token with null. See section 13.

**Send it from the browser, not from a server action.** The 5-per-hour limit is per visitor IP. If the website's server sent the form without forwarding the visitor's IP (section 7), every student would share one limit of 5 an hour. Posting straight from the browser to `https://api.<domain>/enquiries` avoids this. CORS already allows the site's own address.

---

## 9. Enquiry admin screens (Phase 6c, API 0.24.0)
**Who:** COUNSELLOR and ADMIN. An EDITOR gets 403, so hide the Enquiries menu item for editors. Anonymising is ADMIN only. Every write needs the usual `X-BP-Admin: 1` header.

**Badges and the channel warning:** `GET /admin/enquiries/stats` returns:
- `new` and `newLast24h`, for the menu badge
- `byStatus`
- `failedDeliveries`, for a badge on the failed-deliveries screen
- `channels[]` (`{ channel, ready, reason }`). When a channel is not ready, show a banner with `reason`, for example "Email is not set up yet: RESEND_API_KEY is not set on the server." Enquiries still arrive; they're sent once the channel is set up.

- `phoneOtp` (`{ switchedOn, inForce, reason }`, API 0.35.0): `switchedOn` without `inForce` means the Finder opens without a code; show a banner with `reason`.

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
  - `phoneVerified` (API 0.35.0): the student confirmed the number with an SMS code. Show a "Confirmed" tag. The detail has `phoneVerifiedAt`. `city` can be null.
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
- `PATCH /admin/enquiries/{id}` with `{ status }` and/or `{ assignedToId }` (`null` = nobody). Fill the assignee dropdown from **`GET /admin/staff-options`** (section 11), which counsellors can read; `/admin/users` is ADMIN only. Assigning is for information only: every counsellor sees every enquiry.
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

Enquiries older than the setting `enquiry.retentionMonths` (default 24) are anonymised automatically every day.

---

## 10. New settings and alert emails (Phase 6b–6d, API 0.23.0–0.24.1)
Three settings were added. They appear on the existing settings screen automatically, so no new screen is needed:

| Key | What it does | Default |
|---|---|---|
| `enquiry.alertEmails` | Counsellors who get an email for every new enquiry (up to 20) | empty = the email channel shows "not set up yet" |
| `news.alertEmails` | Staff who get news alerts: a source breaking, a source working again, and a daily summary at 9:00 India time of notices waiting and sources needing attention | empty = no news emails |
| `enquiry.retentionMonths` | Enquiries older than this are anonymised every day | 24 |

Optional hints near the relevant screens:
- On the news sources screen: "Get an email when a source breaks: add addresses in Settings → news.alertEmails".
- On the enquiry list, when `channels[]` shows EMAIL not ready because of missing addresses: "Add counsellor addresses in Settings → enquiry.alertEmails".

No public route changed in 0.23.0 or 0.24.1.

---

## 11. Enquiry follow-ups (API 0.25.0, 2026-12-06)
Two small additions asked for after the enquiry screens (PR #48).

**Staff list for the assignee dropdown:** `GET /admin/staff-options`
- **Who:** COUNSELLOR and ADMIN (an EDITOR gets 403, like every enquiry route).
- **Returns:** `{ items: [{ id, name, role }] }`: active staff only, sorted by name. No emails or account details.
- **Use:** fill the "Assigned to" dropdown on the enquiry detail page and the assignee filter on the list, then send the chosen `id` as `assignedToId`. A counsellor can now assign an enquiry to a colleague; before this only an ADMIN could load names, through `/admin/users`.

**New enquiry source `HOME`:**
- The callback form on the home page should send `source: "HOME"` instead of `HEADER_CTA`. Keep `HEADER_CTA` for the "Talk to a counsellor" button in the header.
- Enquiries sent before this change stay `HEADER_CTA`.
- The Sheet and the alert email show it as "Home page". The admin label `HOME: 'Home page'` was already added to `SOURCE_LABEL` in `components/admin/enquiries/data.ts` so `tsc` passes. Only the form's `source` value is left to change.

No other route changed in 0.25.0.

---

## 12. Closing ranks: "Open to all", special stray round, real data (API 0.26.0, 2026-12-09)
The client's 2026 cut-off lists are loaded (151 Indian colleges as **drafts**, 773 closing ranks: MCC deemed MBBS, UP government MBBS, UP private MBBS). Two enum values were added for them.

**New `category` value `OPEN`** (label "Open to all"):
- Deemed and private seats have no category: any student can take them, whatever their category. Those rows have `category: "OPEN"` and `categoryLabel: "Open to all"`.
- Show it like any other category; the category filter on the public closing-rank table and the admin editor should offer it. `CATEGORY_LABEL` in `components/college/closing-rank-labels.ts` already has `OPEN: 'Open to all'`, so `tsc` passes.
- In the admin closing-rank form, staff type "Open to all" as the category label for such a seat (the backend maps it to `OPEN`).

**New `round` value `SPECIAL_STRAY`**: MCC's special stray vacancy round, held after the stray round. It sorts last. `ROUND_LABEL` already has `SPECIAL_STRAY: 'Special stray round'`.

**Bulk upload:** in the `CLOSING_RANKS` upload the **Category column is now optional**; an empty cell is saved as "Open to all". If the upload screen shows the needed columns, drop "Category" from that list. The round cell accepts "Special stray".

**What staff will see:** the 151 colleges are drafts (name, city, state, ownership only; no fees, seats or sources yet). In the admin they appear in the college list and their closing ranks in the college edit screen, which is where staff fill in the rest. **Since 0.27.0** they also have a public BASIC page and appear in the Finder (section 13); they become FULL pages once staff mark them ready.

Nothing else changed in 0.26.0.

### Live data after the 2026-12-12 deploy, and what to do for the next uploads
- **Live now runs 0.27.0** (so `OPEN`, `SPECIAL_STRAY` and the Finder exist there). The closing ranks uploaded earlier (944 rows, year 2025) stay as they are. **345 of them were changed on the server from "General" to "Open to all"** (`category` `OPEN`): the MCC deemed seats, the UP private and minority seats, and the Uttarakhand management and NRI seats, because their lists print no category. Those rows were fixed in place, so **do not upload them again**: the unique key includes the category label, so a second upload would add a duplicate row next to each fixed one.
- **Local database:** if a rank search gives a 500 locally, run `bun run db:deploy` in `backend/`. It is missing the migration that adds `OPEN`.
- **The 151 local draft colleges** (from the client's cut-off lists) are only for the local database. Do not load them to live: the colleges are already there under the panel's names.
- **Upload rule for Andhra Pradesh, Punjab and every list after them:** look at what the source list prints for each seat.
  - **The list prints no category** (the seat is open to every student, e.g. deemed, private, management and NRI seats): leave the **Category cell empty**, or type "Open to all". It is saved as `OPEN` / "Open to all".
  - **The list prints categories** (General/UR, EWS, OBC, SC, ST, or a state's own such as MBC): use them exactly as printed, and keep "General" for the printed General seats. These are the government colleges' reserved-seat lists.
  - **Never label an open seat "General".** "General" tells the student that OBC, SC, ST and EWS seats exist next to it. If the list has no such rows for that college and quota, the seat is "Open to all".
  - **Special stray round:** type "Special stray" in the Round cell.
  - **Two lists with the same quota (API 0.28.1): Andhra Pradesh B1 and B2.** Any quota the backend does not know (so it is saved as `OTHER`) now keeps its own wording as part of the row key. Type the two lists differently in the **Quota** cell, e.g. `AP B1 open to all India` and `AP B2 AP local`, and both are saved. The same words in another case or spacing are still one row ("repeats row N"). No change on the screen or in the API responses; `quotaLabel` already shows the wording.
  - **Check before saving:** in the upload preview, a college and quota that has only one row per round, with no OBC/SC/ST/EWS rows beside it, must be "Open to all", not "General". If a college has General **and** OBC/SC/ST/EWS rows for the same quota, the General rows are right.

---

## 13. College Finder and BASIC college pages (API 0.27.0, 2026-12-09)

### The Finder: `POST /finder/search`
**Body:**
- `score` (NEET marks) **or** `rank` (All-India Rank). Exactly one; both or neither is 422 on `score`.
- `category`: GENERAL, EWS, OBC, SC or ST. Optional `pwd`.
- `homeStateSlug`: the student's home state (decides which state-quota seats count). An unknown slug is 422 on `homeStateSlug`; fill the dropdown from `GET /counselling/states`.
- Optional filters: `budgetInr` (whole course, rupees), `ownership[]` (GOVERNMENT / PRIVATE / DEEMED; PRIVATE includes trust-run colleges since API 0.34.1), `stateSlugs[]`, `text` (the search box), `cursor` (next page).
- Header `X-Unlock-Token`: the `unlockToken` saved from `POST /enquiries` (section 8). **Send it on every Finder call when you have it.**

**Answer:**
- `outcome`:
  - `OK`
  - `BELOW_CUTOFF`: the score is under the NEET qualifying cut-off. There are no results; say so.
  - `NO_RANK_DATA`: no rank could be worked out for that score. Ask for the rank instead.
- `student`: `rankRange {from, to}` (from = best likely rank), `basisYear` (the NEET data year used), `rankGiven`, `category`, `pwd`, `homeState`. Show "Your likely rank: from–to".
- `india`:
  - `items[]`, best fit first:
    - `college`: `slug` (link to `/colleges/{slug}`), name, city, state, ownership, `detailLevel`, `totalCourseFeeInr` (null = "fees not checked yet"), `mbbsSeats`
    - `fit`: `LIKELY` / `CLOSE` / `STRETCH`
    - `compared`: the closing rank the fit is based on (year, counselling body, quota, category label, round, closing AIR)
    - `reasons[]`: `{code, text}`. Show `text` as-is.
  - `totalMatched`, `locked`, `nextCursor`, `closingRankYear`
  - **Years can differ between results (API 0.34.0):** each counselling list is used in its own latest year. Show `compared.year` beside each closing rank; `closingRankYear` is only the newest one. In a score search, a result from a year other than `basisYear` has the reason `NEET_YEAR_DIFFERS`.
- `interpretedAs[]`: chips for the search box. `unparsed[]`: bits that could not be read. `notes[]`: e.g. "Colleges abroad are not in the College Finder yet". Show notes under the chips.
- `meta.disclaimer`: show it with the results.

**Gating (the "2 of 12" design):**
- **Without a valid token:** only the first 2 results come back (setting `finder.freeResultsPerGroup`). `locked` says how many more there are; they are **not in the answer at all**. Show "Unlock N more" with the enquiry form (`source: "FINDER_UNLOCK"`). Then save the token and search again with it.
- **With a valid token:** every result, 20 per page. Send `nextCursor` back as `cursor` for more.

**Phone codes (API 0.35.0, D-300, off by default).** When `finder.phoneOtp` in `GET /site/config` is `true`, the unlock form has two steps, all from the browser:
1. Name, mobile and consent (no city) to `POST /enquiries/otp/send`. 422 is the same as for the enquiry form. `resendAfterSec` is the wait before "send again"; asking sooner answers `sent: false`. The messages of 409, 429 and 503 are written for students.
2. The 6-digit code to `POST /enquiries/otp/verify`. Wrong or old: 422 on `code`. Right: `phoneProof`, which goes in the `X-Phone-Proof` header of `POST /enquiries` with `source: "FINDER_UNLOCK"`. Keep the proof (30 minutes) if that call fails, so the student does not need a new code. 422 on `phoneProof` = ask for a new code.

Tokens kept from before the switch stay valid until they run out. Locally, run the API with `OTP_PROVIDER=fake`: nothing is sent and the code is `123456`.

**Errors:** 404 `NOT_PUBLISHED_YET` when a score is sent and no NEET year is published: show the same "coming soon" as the rank predictor, or ask for the rank.

**Fit labels (the design's wording):**
- LIKELY: "Good chance": last year's closing rank was above your likely rank.
- CLOSE: "Close call": keep it as a backup.
- STRETCH: only sent when nothing else fits.

**Order of results (already sorted; don't re-sort):** LIKELY first, then CLOSE. Within each, the most sought-after college first (the lowest closing rank), so the student sees the best colleges they can still get at the top, not colleges that admitted ranks far below theirs. STRETCH results come nearest miss first.

**Search words:** words in `text` that aren't a budget, type, state etc. (e.g. "manipal") must all appear in the college's name, short name or city. Matching is exact (not typo-tolerant), so the chips from `/finder/parse` (type `WORDS`) are worth showing so the student can see what is being matched.

**Abroad:** not in the Finder yet. If the search box finds abroad words, `notes` says so and the results are Indian colleges only. Hide the abroad tab or show "coming soon".

### Search-box chips: `GET /finder/parse?q=`
- Returns the same reading the search uses: `filters`, `words`, `interpretedAs[]` (chips with `type`, `label`, `text`), `unparsed[]`, `notes[]`.
- Use it to show chips as the student types (debounce it). `POST /finder/search` reads `text` the same way, so this call is only for live chips.
- Fields the student set explicitly (budget, ownership, states) win over what the text says.

### BASIC college pages
- `GET /colleges/{slug}` now has `detailLevel` (`FULL` or `BASIC`) and `indexable`.
- **What BASIC means:** an Indian college that staff haven't checked yet. It has name, city, state, ownership and closing ranks; fees, seats, hospital, description and sources are empty or null. All 151 colleges from the client's cut-off lists are BASIC.
- **On a BASIC page:**
  - add `<meta name="robots" content="noindex">` when `indexable` is false
  - show a "details being checked" note
  - hide empty sections instead of showing blanks
  - show the closing-rank table (`GET /colleges/{slug}/closing-ranks` works for BASIC colleges)
- **Where BASIC colleges appear:** only on their own page and in the Finder. They are **not** in `GET /colleges`, the sitemap, menus, featured lists or "nearby" lists, so the website needs no change there.

---

## 14. Compare (API 0.28.0, 2026-12-12)

`GET /compare?slugs=a,b,c&category=GENERAL`: the side-by-side table. The share link of a comparison is just the slugs, so the page can live at e.g. `/compare?slugs=a,b,c` and pass them straight through. Nothing is stored.

- **Input:** `slugs` = 2 or 3 different college slugs, comma-separated (case does not matter, repeats are ignored; anything else is 422 on `slugs`). `category` (optional, default `GENERAL`) = whose closing ranks the two closing-rank rows show.
- **Which colleges:** every college that has a page, i.e. ready ones and BASIC Indian ones, Indian and foreign mixed. A slug with no public page comes back in `notFound[]` and the table still answers while 2 or more are found (show a small note, e.g. "one college is no longer available"); fewer than 2 found is 404.
- **Columns:** `colleges[]`, in the order requested: name, place, `kind`, `ownership`, `heroImageUrl`, `detailLevel` (`BASIC` = show "details being checked"), `indexable`, `nmcAlert` (red chip when not `NONE`), `dataCheckedAt` and `sources[]` for the "Sources and dates" block.
- **Rows:** `rows[]` is the whole matrix in display order. Each row is `{ key, label, group, unit, appliesTo, values[], differs }`:
  - `values` has one entry per college, in the same order as `colleges`. **`null` = not recorded yet, or the row does not apply to that college: show "Not available yet" or a dash, never 0 or "No".** (`serviceBondYears: 0` really means no bond.)
  - `unit` tells how to format: `INR` rupees, `MONTHS`, `YEARS`, `COUNT`, `RANK` (All-India Rank, lower is harder), `YEAR`, `BOOLEAN`, `TEXT`, and `STATUS` (a code to map to a chip: `LISTED / NOT_LISTED / UNKNOWN`, `MEETS / DOES_NOT_MEET / UNKNOWN`, `NONE / ADVISORY / WARNING`, or an ownership such as `DEEMED`).
  - `group` (`BASICS`, `FEES`, `COURSE`, `RECOGNITION`, `ADMISSION`) is for section headings.
  - `differs` drives the highlight and the "Show only what's different" switch. Hide rows with `differs: false` when the switch is on. No comparing logic is needed on the website.
  - A row appears only if it applies to at least one of the colleges (a comparison of two Indian colleges has no "Teaching language" row). A row about one kind does not light up just because a college of the other kind is in the table.
- **Closing-rank rows:** `closingRankNational` ("All-India / deemed quota") and `closingRankState` ("State quota, home-state students only"), both for `closingRanks.year` (the newest year among the colleges; a college without it shows null). Show `closingRanks.note` under them and `meta.disclaimer` on the page.
- **Fees:** `totalCourseFeeInr` is the whole-course fee in rupees at today's exchange rate (same figure as the college page). A BASIC college has none yet (null). Since API 0.29.0 (D-293) there are no year-1 tuition/hostel rows.
- **Caching:** supports `ETag` / `If-None-Match` like the college page.
- **Enquiry:** the Compare page's "Talk to a counsellor" form uses enquiry `source: COMPARE` and `collegeSlugs` (section 8).

---

## What to work on now (2026-12-12)
The admin screens and data-entry work in the order below are still first, because staff use them before launch. **The new pieces are the College Finder (step 5a below, section 13) and Compare (step 5b, section 14).** It is the first public tool backed by real data: 151 Indian colleges with 2026 closing ranks are in the database. Build:
1. **The Finder page.** Form: score or rank, category, PwD, home state; optional budget, college type, states and the search box with chips. Results show the fit label, college name and place, the closing rank compared, and the `reasons` lines. Below them, "Unlock N more" opens the enquiry form; then search again with the token. Show `meta.disclaimer`.
2. **The BASIC college page.** The same college page template when `detailLevel` is `BASIC`: `noindex`, a "details being checked" note, empty sections hidden, and the closing-rank table shown.
3. **The Compare page** (section 14): `/compare?slugs=a,b,c`. Columns from `colleges[]`, rows from `rows[]` grouped by `group`, highlight and the "Show only what's different" switch from `differs`, null shown as "Not available yet", the closing-rank note and `meta.disclaimer` under the table, a note when `notFound` is not empty, and an "Add a college" picker limited to 3 (search it with `GET /colleges?q=`). A "Compare" button on college cards and pages that builds the link. Until Compare is deployed to live, develop against your local backend.
4. **Upload Andhra Pradesh and Punjab** closing ranks with the rule in section 12 (open seats = empty category, never "General").
5. **The rank predictor**, if not already connected: the Finder uses the same score-to-rank data.

## Suggested frontend order
1. **Coming-soon switch** (`site.publicLaunched`, section 1): needed before the VPS deploy.
2. **Admin screens staff use first, for data entry:**
   - college edit with fees, sources and closing ranks, plus the closing-ranks upload kind and counselling bodies
   - country page editor and state page editor
   - pages and guides, and the FAQ editor
   - featured lists on the homepage admin
3. **Enquiry admin screens** (section 9): list, detail with notes, failed deliveries, anonymise, and the "not set up yet" banner. Counsellors need these as soon as the form is live.
4. **Enquiry form** (section 8): connect "Talk to a counsellor" and the Contact page, sent **from the browser**.
4a. **Closing ranks 0.26.0** (section 12): check that the admin closing-rank editor and the upload screen handle `OPEN` and `SPECIAL_STRAY` (labels are in place; filters and the upload's column hint may need a look).
5. **Swap the sample data files for the real endpoints:**
   - `countries.ts` → `/countries/{slug}`
   - `states.ts` → `/counselling/states/{slug}`
   - `home.ts` guides and destinations → `/guides` + `/countries` + `featured`
   - `navigation.server.ts` → `/navigation/explore`
   - then the new routes `/neet/{slug}` and `/{about,contact,…}`, and the closing-rank table on India college pages
5a. **College Finder page** (section 13): form, results with fit labels and reasons, locked count with the unlock form, search-box chips; and the BASIC variant of the college page (noindex, "details being checked", hide empty sections).
5b. **Compare page** (section 14): the matrix, the "only what's different" switch, the add-a-college picker, share link = the slugs.
6. **`sitemap.xml`** from `/sitemap`.
7. **Before the public launch:** section 7 (forward the visitor's IP on server-side calls), and the `NOT_PUBLISHED_YET` state on the rank predictor.

## Not built yet (don't build UI for these)
- The **abroad half of the Finder**: not built yet (Compare is built, section 14).
- **Turnstile / CAPTCHA:** not planned for launch.
