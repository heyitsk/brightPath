import { Elysia } from "elysia";
import { errorResponses } from "../../lib/errors";
import { sendCacheable } from "../../lib/http-cache";
import { CompareQuery, CompareResponse } from "./compare.schemas";
import { compareColleges } from "./compare.service";

export const compareRoutes = new Elysia({ prefix: "/compare", tags: ["Compare"] }).get(
  "/",
  async (ctx) => sendCacheable(ctx, await compareColleges(ctx.query.slugs, ctx.query.category), { maxAgeSec: 60, staleWhileRevalidateSec: 300 }),
  {
    query: CompareQuery,
    detail: {
      summary: "Compare 2 or 3 colleges",
      description:
        "A side-by-side table of 2 or 3 colleges: `colleges` are the columns, `rows` the lines, each with one value per college and `differs` so \"Show only what's different\" and the highlighting need no logic on the website. " +
        "Indian and foreign colleges can be mixed; a row that does not apply to a college shows null for it (and is not highlighted because of it). null always means \"not recorded yet\" or \"not applicable\": never show it as 0 or \"no\". " +
        "Colleges are the ones that have a page: ready ones, and BASIC Indian ones whose details are still being checked (`detailLevel`, fee and hospital cells empty). A foreign college needs a live country. " +
        "The two closing-rank rows use the same rule as the College Finder (latest year, rounds 1-3, highest closing rank) for `category` (default GENERAL, plus General and Open to all seats); see `closingRanks.note`.\n\n" +
        "`slugs` must hold 2 or 3 different slugs (422 otherwise). Slugs with no public page come back in `notFound`; the comparison still answers while 2 or more are found, otherwise 404 (a draft and a college that does not exist look the same). " +
        "Stateless: the share link is just the slugs. Show `meta.disclaimer`. Supports `ETag` / `If-None-Match`.",
    },
    response: { 200: CompareResponse, ...errorResponses(404, 422, 429) },
  },
);
