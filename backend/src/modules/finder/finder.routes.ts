import { Elysia, t } from "elysia";
import { errorResponses } from "../../lib/errors";
import { FinderSearchBody, FinderSearchResponse, ParseResponseSchema } from "./finder.schemas";
import { parseForFinder, searchFinder } from "./finder.service";
import { MAX_QUERY_LENGTH } from "./query-parser";

export const finderRoutes = new Elysia({ prefix: "/finder", tags: ["Finder"] })
  .post("/search", async ({ body, headers }) => searchFinder(body, headers["x-unlock-token"]), {
    body: FinderSearchBody,
    headers: t.Object({ "x-unlock-token": t.Optional(t.String({ maxLength: 500, description: "The `unlockToken` from `POST /enquiries`. Valid = every result is sent." })) }),
    detail: {
      summary: "College Finder (Indian colleges)",
      description:
        "Matches the student against past closing ranks. Send `score` (turned into an All-India rank range with the NEET data of the newest closing-rank year, or the newest year with score counts when that year has none) or `rank`, plus `category`, `pwd` and `homeStateSlug`.\n\n" +
        "- **Seats counted:** All-India, deemed and central-institute seats for everyone; state-quota seats for home-state students, and for everyone at private colleges of states whose private seats are open to all (setting `finder.privateStateQuotaOpenStates`, UP for now). Minority, NRI, management and ESIC seats are not counted (shown on the college page).\n" +
        "- **Categories:** the student's own, General and Open to all; PwD seats only for PwD students.\n" +
        "- **Closing rank compared:** the highest in rounds 1-3; stray rounds are not used. Each list (counselling body, quota, category) counts in its own latest year, so results can be from different years (`compared.year`).\n" +
        "- **Colleges:** ready ones, and BASIC ones whose details are still being checked (`detailLevel`). Abroad results are not in the Finder yet.\n" +
        "- **Gating:** without a valid `X-Unlock-Token` only the first `finder.freeResultsPerGroup` results are sent and `locked` counts the rest; with it, every result in pages of 20 (`nextCursor`).\n" +
        "- `outcome` BELOW_CUTOFF / NO_RANK_DATA come with no results. 404 `NOT_PUBLISHED_YET` when a score is sent and no NEET year is published. 422 when neither or both of `score` and `rank` are sent, or the home state is unknown.\n\n" +
        "Show `meta.disclaimer` with the results.",
    },
    response: { 200: FinderSearchResponse, ...errorResponses(404, 422, 429) },
  })
  .get("/parse", async ({ query }) => parseForFinder(query.q), {
    query: t.Object({ q: t.String({ maxLength: MAX_QUERY_LENGTH, description: 'The search box text, e.g. "deemed in Karnataka under 1 crore"' }) }),
    detail: {
      summary: "Read the Finder's search box",
      description:
        "What the plain-words search understood, as chips for the search box: budget (lakh / crore / rupees), ownership, states, abroad words, language, course length, cheapest-first, and leftover name/city words. " +
        "Keyword rules only, no AI. `POST /finder/search` applies the same reading to its `text`.",
    },
    response: { 200: ParseResponseSchema, ...errorResponses(422, 429) },
  });
