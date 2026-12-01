import { Elysia, t } from "elysia";
import { errorResponses } from "../../lib/errors";
import { sendCacheable } from "../../lib/http-cache";
import { staffGuard } from "../../plugins/auth";
import {
  CountryContentAdminSchema, CountryContentBody, CountryListSchema, CountryPageSchema, FaqListAdminSchema, FaqPublicSchema, FaqScopeSchema, FaqsReplaceBody,
  StateCounsellingAdminSchema, StateCounsellingBody, StateListSchema, StatePageSchema,
  ExploreNavigationSchema, SitemapSchema,
  CreatePageBody, GuideListSchema, PageAdminSchema, PageKindSchema, PageListAdminSchema, PublicGuideSchema, PublicPageSchema, UpdatePageBody,
} from "./content.schemas";
import { getCountryContentAdmin, getPublicCountry, listPublicCountries, publishCountryContent, saveCountryContent, unpublishCountryContent } from "./country-content.service";
import { listFaqsAdmin, publicFaqsBySlug, replaceFaqs } from "./faq.service";
import { getExploreNavigation, getSitemap } from "./navigation.service";
import { createPage, deletePage, getPageAdmin, getPublicGuide, getPublicPage, listPagesAdmin, listPublicGuides, publishPage, unpublishPage, updatePage } from "./content-page.service";
import { getPublicStateCounselling, getStateCounsellingAdmin, listPublicStates, publishStateCounselling, saveStateCounselling, unpublishStateCounselling } from "./state-counselling.service";

const editorNote = " Requires role EDITOR or ADMIN. Writes need the `X-BP-Admin: 1` header.";
const anyStaffNote = " Open to every staff role.";
const idParam = t.Object({ id: t.String({ format: "uuid" }) });
const slugParam = t.Object({ slug: t.String({ minLength: 1, maxLength: 120, pattern: "^[a-zA-Z0-9-]+$" }) });
const faqQuery = t.Object({ scope: FaqScopeSchema, refId: t.Optional(t.String({ format: "uuid", description: "The country, state or guide id; leave out for site-wide scopes" })) });
const cache = { maxAgeSec: 60, staleWhileRevalidateSec: 300 };

// ---- public ----

export const contentPublicRoutes = new Elysia()
  .get("/countries", async (ctx) => sendCacheable(ctx, await listPublicCountries(), cache), {
    detail: {
      tags: ["Countries"],
      summary: "Study-abroad countries",
      description: "Every country, LIVE first, with its live-college count, whether it has a page, and an NMC alert flag. Use it for the homepage destinations and the country menu. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: CountryListSchema, ...errorResponses(429) },
  })
  .get("/countries/:slug", async (ctx) => sendCacheable(ctx, await getPublicCountry(ctx.params.slug), cache), {
    params: slugParam,
    detail: {
      tags: ["Countries"],
      summary: "A country page",
      description:
        "The country page written by staff: introduction, why students choose it, recognition, who can apply, cautions, costs, FAQs, sources and dates, NMC notices, and today's exchange rate. " +
        "Markdown fields are text: render them as Markdown with HTML switched off. The college list comes from `GET /colleges?kind=ABROAD&country={slug}`. Show `meta.disclaimer`. " +
        "404 for an unknown country, a country that is not live, or one whose page is not published (all look the same). Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: CountryPageSchema, ...errorResponses(404, 422, 429) },
  })
  .get("/counselling/states", async (ctx) => sendCacheable(ctx, await listPublicStates(), cache), {
    detail: {
      tags: ["Counselling"],
      summary: "States and their counselling pages",
      description: "Every state and union territory, those with a counselling page first, with who runs the counselling and how many of its colleges are live. Use it for the state menu. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: StateListSchema, ...errorResponses(429) },
  })
  .get("/counselling/states/:slug", async (ctx) => sendCacheable(ctx, await getPublicStateCounselling(ctx.params.slug), cache), {
    params: slugParam,
    detail: {
      tags: ["Counselling"],
      summary: "A state counselling page",
      description:
        "The page written by staff: who runs the counselling, which seats it fills, who can apply, the steps (a step's `date` stays null until the official notice gives it, never guessed), sources and dates, and FAQs. " +
        "Markdown fields are text: render them with HTML switched off. The college table comes from `GET /colleges?kind=INDIA&state={slug}`; `closingRankYears` says whether closing ranks exist. Show `meta.disclaimer`. " +
        "404 for an unknown state, a state that is not live, or one whose page is not published (all look the same). Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: StatePageSchema, ...errorResponses(404, 422, 429) },
  })
  .get("/pages/:slug", async (ctx) => sendCacheable(ctx, await getPublicPage(ctx.params.slug), cache), {
    params: slugParam,
    detail: {
      tags: ["Content"],
      summary: "A site page (About, Contact, legal, How we check)",
      description: "A published site page. `body` is Markdown: render it with HTML switched off. Guides are under `/guides`. 404 for an unknown or unpublished page. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: PublicPageSchema, ...errorResponses(404, 422, 429) },
  })
  .get("/guides", async (ctx) => sendCacheable(ctx, await listPublicGuides(), cache), {
    detail: { tags: ["Content"], summary: "NEET guides", description: "Published guides (cards: title, summary, dates) in the staff's order. Each guide's page is at `/neet/{slug}` on the site. Supports `ETag` / `If-None-Match`." },
    response: { 200: GuideListSchema, ...errorResponses(429) },
  })
  .get("/guides/:slug", async (ctx) => sendCacheable(ctx, await getPublicGuide(ctx.params.slug), cache), {
    params: slugParam,
    detail: {
      tags: ["Content"],
      summary: "A NEET guide",
      description: "A published guide with its sources, check date and FAQs. `body` is Markdown: render it with HTML switched off. 404 for an unknown or unpublished guide. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: PublicGuideSchema, ...errorResponses(404, 422, 429) },
  })
  .get("/navigation/explore", async (ctx) => sendCacheable(ctx, await getExploreNavigation(), cache), {
    detail: {
      tags: ["Navigation"],
      summary: "Data for the menus and footer",
      description:
        "Everything the Explore menu, phone sheet and footer need that comes from data: live countries (page or not, college count, NMC alert, up to 8 live colleges each), coming-soon countries, states with a page or live colleges, published guides and site pages. " +
        "Labels and fixed links (Rank Predictor, Exams, ...) and the site's URL patterns stay in the frontend. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: ExploreNavigationSchema, ...errorResponses(429) },
  })
  .get("/sitemap", async (ctx) => sendCacheable(ctx, await getSitemap(), { maxAgeSec: 300, staleWhileRevalidateSec: 3600 }), {
    detail: {
      tags: ["Content"],
      summary: "Every public page, for sitemap.xml",
      description: "Slugs and last-changed times of every public college, country page, state counselling page, guide, site page and news item, grouped by type. The frontend turns them into URLs. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: SitemapSchema, ...errorResponses(429) },
  })
  .get("/faqs", async (ctx) => sendCacheable(ctx, await publicFaqsBySlug(ctx.query.scope, ctx.query.ref), cache), {
    query: t.Object({ scope: FaqScopeSchema, ref: t.Optional(t.String({ maxLength: 120, description: "The page's slug, for COUNTRY, STATE and GUIDE (e.g. `russia`)" })) }),
    detail: {
      tags: ["Content"],
      summary: "FAQs for a page",
      description: "Published questions and answers in display order. Answers are Markdown. An unknown or unpublished page gives an empty list. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: t.Object({ items: t.Array(FaqPublicSchema) }), ...errorResponses(422, 429) },
  });

// ---- admin: reading (any staff) ----

export const contentReadRoutes = new Elysia({ tags: ["Admin · Content"] })
  .use(staffGuard())
  .get("/admin/countries/:id/content", ({ params }) => getCountryContentAdmin(params.id), {
    params: idParam,
    detail: { summary: "A country page (admin)", description: "The page as saved (draft or published), its sources and FAQs, and `missing`: what publishing still needs. Works before anything is written (empty page)." + anyStaffNote },
    response: { 200: CountryContentAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .get("/admin/states/:id/counselling", ({ params }) => getStateCounsellingAdmin(params.id), {
    params: idParam,
    detail: { summary: "A state counselling page (admin)", description: "The page as saved (draft or published), its steps, sources and FAQs, and `missing`: what publishing still needs. Works before anything is written." + anyStaffNote },
    response: { 200: StateCounsellingAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .get("/admin/pages", ({ query }) => listPagesAdmin(query), {
    query: t.Object({ kind: t.Optional(PageKindSchema), status: t.Optional(t.Union([t.Literal("DRAFT"), t.Literal("PUBLISHED")])) }),
    detail: { summary: "List guides and site pages", description: "Every page, drafts included, grouped by kind and in the staff's order." + anyStaffNote },
    response: { 200: PageListAdminSchema, ...errorResponses(401, 403, 422) },
  })
  .get("/admin/pages/:id", ({ params }) => getPageAdmin(params.id), {
    params: idParam,
    detail: { summary: "A guide or site page (admin)", description: "The page as saved, its sources, its FAQs (guides), and `missing`: what publishing still needs." + anyStaffNote },
    response: { 200: PageAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .get("/admin/faqs", ({ query }) => listFaqsAdmin(query.scope, query.refId), {
    query: faqQuery,
    detail: { summary: "FAQs of one page (admin)", description: "Every question, hidden ones included, in display order." + anyStaffNote },
    response: { 200: FaqListAdminSchema, ...errorResponses(401, 403, 404, 422) },
  });

// ---- admin: writing (EDITOR or ADMIN) ----

export const contentAdminRoutes = new Elysia({ tags: ["Admin · Content"] })
  .use(staffGuard({ roles: ["EDITOR"] }))
  .put("/admin/countries/:id/content", ({ staff, params, body }) => saveCountryContent(staff, params.id, body), {
    params: idParam,
    body: CountryContentBody,
    detail: {
      summary: "Save a country page",
      description:
        "Saves what is sent (draft or live); lists replace the stored lists, and `sources` replaces the source list. Long text is Markdown; a value containing HTML is refused with the field named. " +
        "A published page cannot be saved into an incomplete state (422 with the missing items): unpublish it first." + editorNote,
    },
    response: { 200: CountryContentAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .post("/admin/countries/:id/content/publish", ({ staff, params }) => publishCountryContent(staff, params.id), {
    params: idParam,
    detail: {
      summary: "Publish a country page",
      description: "Needs an introduction, at least one reason to study there, the recognition explainer, at least one source and the last-checked date (422 lists what is missing). The page shows on the site once the country is also LIVE." + editorNote,
    },
    response: { 200: CountryContentAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .post("/admin/countries/:id/content/unpublish", ({ staff, params }) => unpublishCountryContent(staff, params.id), {
    params: idParam,
    detail: { summary: "Unpublish a country page", description: "Takes the page off the site; the text is kept as a draft." + editorNote },
    response: { 200: CountryContentAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .put("/admin/states/:id/counselling", ({ staff, params, body }) => saveStateCounselling(staff, params.id, body), {
    params: idParam,
    body: StateCounsellingBody,
    detail: {
      summary: "Save a state counselling page",
      description:
        "Saves what is sent (draft or live); `steps` and `sources` replace the stored lists. The counselling body must be this state's own STATE body (422 otherwise). Step dates only from the official notice. Long text is Markdown; HTML is refused. " +
        "A published page cannot be saved into an incomplete state." + editorNote,
    },
    response: { 200: StateCounsellingAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .post("/admin/states/:id/counselling/publish", ({ staff, params }) => publishStateCounselling(staff, params.id), {
    params: idParam,
    detail: {
      summary: "Publish a state counselling page",
      description: "Needs the counselling body, the seats rule, who can apply, at least one step, at least one source and the last-checked date (422 lists what is missing). The page shows on the site once the state is also live." + editorNote,
    },
    response: { 200: StateCounsellingAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .post("/admin/states/:id/counselling/unpublish", ({ staff, params }) => unpublishStateCounselling(staff, params.id), {
    params: idParam,
    detail: { summary: "Unpublish a state counselling page", description: "Takes the page off the site; the text is kept as a draft." + editorNote },
    response: { 200: StateCounsellingAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .post(
    "/admin/pages",
    async ({ staff, body, set }) => {
      const res = await createPage(staff, body);
      set.status = 201;
      return res;
    },
    {
      body: CreatePageBody,
      detail: { summary: "Create a guide or site page", description: "Starts as a draft. 422 if the slug is taken or not lower-case-with-hyphens. Long text is Markdown; HTML is refused." + editorNote },
      response: { 201: PageAdminSchema, ...errorResponses(401, 403, 422) },
    },
  )
  .patch("/admin/pages/:id", ({ staff, params, body }) => updatePage(staff, params.id, body), {
    params: idParam,
    body: UpdatePageBody,
    detail: {
      summary: "Edit a guide or site page",
      description: "Send only what changes. The slug can change only until the page is first published (links would break). A published page cannot be saved into an incomplete state." + editorNote,
    },
    response: { 200: PageAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .post("/admin/pages/:id/publish", ({ staff, params }) => publishPage(staff, params.id), {
    params: idParam,
    detail: {
      summary: "Publish a guide or site page",
      description: "Every page needs its body. A guide also needs a summary, at least one source and the last-checked date (422 lists what is missing). Publishing fixes the slug for good." + editorNote,
    },
    response: { 200: PageAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .post("/admin/pages/:id/unpublish", ({ staff, params }) => unpublishPage(staff, params.id), {
    params: idParam,
    detail: { summary: "Unpublish a guide or site page", description: "Takes it off the site; the text is kept as a draft and the slug stays reserved." + editorNote },
    response: { 200: PageAdminSchema, ...errorResponses(401, 403, 404, 422) },
  })
  .delete(
    "/admin/pages/:id",
    async ({ staff, params }) => {
      await deletePage(staff, params.id);
      return { ok: true as const };
    },
    {
      params: idParam,
      detail: { summary: "Delete a draft page", description: "Only a page that was never published can be deleted (409 otherwise: unpublish it instead)." + editorNote },
      response: { 200: t.Object({ ok: t.Literal(true) }), ...errorResponses(401, 403, 404, 409, 422) },
    },
  )
  .put("/admin/faqs", ({ staff, query, body }) => replaceFaqs(staff, query.scope, query.refId, body.items), {
    query: faqQuery,
    body: FaqsReplaceBody,
    detail: {
      summary: "Replace the FAQs of one page",
      description: "Send the complete list in display order; it replaces what was there. Answers are Markdown (HTML refused). `refId` is required for COUNTRY, STATE and GUIDE and refused for the site-wide scopes." + editorNote,
    },
    response: { 200: FaqListAdminSchema, ...errorResponses(401, 403, 404, 422) },
  });
