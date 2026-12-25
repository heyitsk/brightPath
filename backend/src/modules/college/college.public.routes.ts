import { Elysia, t } from "elysia";
import { errorResponses } from "../../lib/errors";
import { sendCacheable } from "../../lib/http-cache";
import { CollegeListSchema, CollegePageSchema, PublicOwnershipSchema } from "./college.public.schemas";
import { getPublicCollege, listPublicColleges } from "./college.public.service";
import { CategorySchema, PublicClosingRanksSchema, QuotaSchema, RoundSchema } from "../counselling/counselling.schemas";
import { getPublicClosingRanks } from "../counselling/counselling.service";

export const collegePublicRoutes = new Elysia({ prefix: "/colleges", tags: ["Colleges"] })
  .get(
    "/",
    async (ctx) => sendCacheable(ctx, await listPublicColleges(ctx.query), { maxAgeSec: 60, staleWhileRevalidateSec: 300 }),
    {
      query: t.Object({
        kind: t.Optional(t.Union([t.Literal("INDIA"), t.Literal("ABROAD")], { description: "Only Indian or only foreign colleges" })),
        country: t.Optional(t.String({ maxLength: 60, description: "Country slug, e.g. `russia`" })),
        state: t.Optional(t.String({ maxLength: 60, description: "State slug, e.g. `maharashtra`" })),
        ownership: t.Optional(PublicOwnershipSchema),
        q: t.Optional(t.String({ maxLength: 100, description: "Words in the college name, short name or city" })),
        minFeeInr: t.Optional(t.Integer({ minimum: 0, maximum: 2_000_000_000, description: "Whole-course fee in rupees, at least" })),
        maxFeeInr: t.Optional(t.Integer({ minimum: 0, maximum: 2_000_000_000, description: "Whole-course fee in rupees, at most (the budget)" })),
        sort: t.Optional(t.Union([t.Literal("name"), t.Literal("fee_asc"), t.Literal("fee_desc")], { description: "`name` (default, A to Z), `fee_asc` (cheapest first) or `fee_desc`" })),
        page: t.Optional(t.Integer({ minimum: 1, maximum: 1000, description: "Page number, starting at 1 (default 1)" })),
        pageSize: t.Optional(t.Integer({ minimum: 1, maximum: 50, description: "Colleges per page (default 24)" })),
      }),
      detail: {
        summary: "List colleges",
        description:
          "The college directory. Only colleges that staff have marked ready are listed, and a foreign college only once its country is live. " +
          "Each item is a card with the chips (NMC alert, NMC recognition, WDOMS, NMC 2021 rules), the whole-course fee in rupees, the MBBS seats (Indian colleges) and the date its data was last checked. " +
          "`facets` gives the filter options with counts; `ownership` and `totalFeeInr` follow `kind` when it is given. Supports `ETag` / `If-None-Match`. Unknown country or state slugs simply match nothing.",
      },
      response: { 200: CollegeListSchema, ...errorResponses(422, 429) },
    },
  )
  .get(
    "/:slug",
    async (ctx) => sendCacheable(ctx, { college: await getPublicCollege(ctx.params.slug) }, { maxAgeSec: 60, staleWhileRevalidateSec: 300 }),
    {
      params: t.Object({ slug: t.String({ minLength: 1, maxLength: 120, pattern: "^[a-zA-Z0-9-]+$", description: "The college's web address part" }) }),
      detail: {
        summary: "A college page",
        description:
          "Everything for one college page. `kind` decides the layout: INDIA fills `india`, ABROAD fills `abroad`. The fee is one whole-course figure (`fee.total` in `fee.currency`, with its rupee value); show `fee.rateAsOf` beside the converted amount. " +
          "`nmc` carries the red alert state and notices; `sources` is the \"Sources and dates\" block. " +
          "`detailLevel` BASIC (with `indexable: false`) is an Indian college shown before staff have checked its details: it has a name, place, ownership and closing ranks, and the rest is empty. " +
          "404 for a college that does not exist, is a draft without closing ranks, or is a foreign college that is not ready or whose country is not live yet (all look the same). Supports `ETag` / `If-None-Match`.",
      },
      response: { 200: t.Object({ college: CollegePageSchema }), ...errorResponses(404, 422, 429) },
    },
  )
  .get(
    "/:slug/closing-ranks",
    async (ctx) => sendCacheable(ctx, await getPublicClosingRanks(ctx.params.slug, ctx.query), { maxAgeSec: 60, staleWhileRevalidateSec: 300 }),
    {
      params: t.Object({ slug: t.String({ minLength: 1, maxLength: 120, pattern: "^[a-zA-Z0-9-]+$", description: "The college's web address part" }) }),
      query: t.Object({
        year: t.Optional(t.Integer({ minimum: 2015, maximum: 2100, description: "Only this counselling year" })),
        quota: t.Optional(QuotaSchema),
        category: t.Optional(CategorySchema),
        round: t.Optional(RoundSchema),
        pwd: t.Optional(t.Boolean({ description: "true = only PwD seats, false = only non-PwD seats" })),
      }),
      detail: {
        summary: "Past closing ranks of an Indian college",
        description:
          "The closing ranks of past counselling rounds: the last All-India Rank that got a seat, per year, counselling body, quota, category, PwD and round, each with its official source and check date. " +
          "Lower is harder. `category` is null for a state category that is not one of the 5 national ones: show `categoryLabel`. Show `definition` and `meta.disclaimer` with the table. " +
          "Also answers for BASIC colleges (see `GET /colleges/{slug}`). 404 for a college that does not exist, has no page, or is a foreign college. Supports `ETag` / `If-None-Match`.",
      },
      response: { 200: PublicClosingRanksSchema, ...errorResponses(404, 422, 429) },
    },
  );
