# Compare page: plan

*2027-01-01. Branch `feat/frontend-compare`. **The page is built (steps 1 to 3); both decisions below were accepted by the owner.** Ticking colleges in the College Finder and the college list is built too (second PR, D-302).*

## Goal
A student puts 2 or 3 colleges side by side (Indian, foreign or mixed), sees what differs, and can share the link or ask a counsellor about them.

The backend is done and live (`GET /compare`, D-287 to D-291; handoff section 14). **This is frontend work only: no API change, no migration.**

## The page
Address: `/compare?slugs=a,b,c&category=OBC`. Everything is in the address, so the link is the share link and nothing is stored (saved shortlists are out of scope).

| Colleges in the link | What shows |
|---|---|
| 0 | Short intro and the college search |
| 1 | That college, and the search to add another. The API refuses a single slug (422), so this state reads `GET /colleges/{slug}` |
| 2 or 3 | The comparison. With 2, an "Add a college" search |
| More than 3 | A note, with a link that compares the first 3 |
| A broken slug | Treated as a college that is not available |
| One no longer public (`notFound`) | The table, with a note that one college is no longer available |
| Fewer than 2 found (404) | A note, the one that was found (if any), and the search |

Top to bottom:
1. Heading, then the category choice (General, EWS, OBC, SC, ST), which changes only the two closing-rank rows.
2. Column heads: name (links to its page), city and state or country, Remove. "Details being checked" for BASIC colleges, and a red chip for an NMC alert.
3. Rows under the five groups, with differing rows highlighted and a "Show only what's different" switch.
4. Closing-rank year and note, then the `NOT_GUARANTEED` disclaimer, both from the API; with a foreign college also `FOREIGN_COLLEGES_NMC`.
5. Sources and dates for each college.
6. "Talk to a counsellor", sent with source `COMPARE`, the college slugs and the category.

## Rules for the values
Checked against the live API on 2027-01-01.

- **`null` has two meanings.** If the row's `appliesTo` does not match the college's kind, show "Does not apply". Otherwise show "Not recorded". Never 0 or "No". A service bond of `0` means "No bond".
- **Rows with no value for any college are left out** and named in one line below the table ("Not recorded for these colleges: ..."). In the live comparisons tried, hospital beds, service bond and stipend were empty for every Indian college, so otherwise three rows would be blank.
- **An empty closing rank reads "None in this list".** Some colleges have only management, NRI or minority ranks, which these rows leave out (D-288). The cell links to the college's own closing ranks.
- **Wording:** Indian colleges "Recognised by NMC"; foreign ones "Listed in WDOMS" and "Meets NMC 2021 rules". Never "NMC approved".
- Fees in lakh, and ranks with Indian digit grouping and "lower is harder" beside them.

## Ways in
- **College pages:** the hidden "Add to compare" buttons come on, linking to `/compare?slugs=<this college>`. Today they point to plain `/compare`, which would lose the college.
- **Menus, footer and sitemap:** add `/compare`. The menu entries already exist and appear once the page is registered.
- **College Finder and college list:** see decision 1.

## Files
| File | Change |
|---|---|
| `src/routes/compare.tsx`, `src/routes.ts` | New route: server-side loader, meta, error page |
| `src/components/compare/compare.ts` | Read and build the address, format a value by its `unit` |
| `src/components/compare/CompareTable.tsx` | The table and the "only what's different" switch |
| `src/components/compare/AddCollege.tsx` | Search, using `GET /colleges?q=` in the loader, so it works without JavaScript |
| `src/styles/pages/compare.css` | Page-only styles. `components.css` already has the design's `.cmp` grid and is not changed |
| `IndiaCollege.tsx`, `AbroadCollege.tsx`, `features.ts` | Correct the links, turn on `COMPARE_LIVE` |
| `navigation.ts`, `sitemap.server.ts` | Register `/compare` |

- **Phones:** 3 columns have to fit 360 px. Each row's label sits above its values, as in the `.cmp` grid, so there is no sideways scrolling. Table roles are kept for screen readers.
- **Search engines:** `/compare` can be indexed; any address with colleges in it is `noindex,follow` with `/compare` as canonical, as the Finder does.

## Steps
1. Route, loader, all the page states above, and the table.
2. Search, add, remove and category.
3. Turn on the links, menus and sitemap; counsellor form.

One PR. It goes live only when merged and deployed.

## Done when
- Typecheck, lint and build pass with no warnings. (The frontend has no automated tests.)
- Checked in a browser at 360 px and 1280 px: 2 Indian, 3 Indian, Indian with foreign, 2 foreign, a BASIC college if one exists, a missing slug, 1 slug, 4 slugs, and with JavaScript off.
- For 3 comparisons, every value matches the college's own page.
- The enquiry form is checked against a local backend, so no test enquiry reaches the counsellors.

## Decisions for the owner
1. **Compare from the College Finder and the college list?** Recommended: yes, as a second PR: tick up to 3 colleges, then "Compare". It is the most natural way in, but it touches two working pages, so the page itself should ship first.
2. **Leave out rows that are empty for every college?** Recommended: yes, as above. The alternative is to show them as "Not recorded".

## Not included
PwD closing ranks (none of the 2026 state files has any), management and NRI ranks in the table (D-288), saved comparisons, PDF export.

## To note
The v3 design files (`_reference/`) are not on this machine. The `.cmp` styles copied from `04-compare.html` are, so the layout follows those. If the frontend developer has the original, compare against it before merging.
