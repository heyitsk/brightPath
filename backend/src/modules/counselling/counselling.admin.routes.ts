import { Elysia, t } from "elysia";
import { errorResponses } from "../../lib/errors";
import { staffGuard } from "../../plugins/auth";
import {
  BodySchema, ClosingRankSchema, ClosingRankWrite, CreateBodyBody, CreateClosingRankBody, QuotaSchema, RoundSchema, UpdateBodyBody, UpdateClosingRankBody,
} from "./counselling.schemas";
import {
  createBody, createClosingRank, deleteBody, deleteClosingRank, listBodies, listCollegeClosingRanks, updateBody, updateClosingRank,
} from "./counselling.service";

const editorNote = " Requires role EDITOR or ADMIN. Writes need the `X-BP-Admin: 1` header.";
const anyStaffNote = " Open to every staff role (COUNSELLOR, EDITOR, ADMIN).";
const idParam = t.Object({ id: t.String({ format: "uuid" }) });
const Ok = t.Object({ ok: t.Literal(true) });

/** Reading: every staff role (counsellors look up closing ranks when talking to students). */
export const counsellingReadRoutes = new Elysia()
  .use(staffGuard())
  .get("/admin/counselling-bodies", () => listBodies(), {
    detail: { tags: ["Admin · Counselling"], summary: "List counselling bodies", description: "MCC first, then the state bodies A to Z, with how many closing ranks cite each." + anyStaffNote },
    response: { 200: t.Object({ items: t.Array(BodySchema) }), ...errorResponses(401, 403) },
  })
  .get("/admin/colleges/:id/closing-ranks", ({ params, query }) => listCollegeClosingRanks(params.id, query), {
    params: idParam,
    query: t.Object({
      year: t.Optional(t.Integer({ minimum: 2015, maximum: 2100 })),
      quota: t.Optional(QuotaSchema),
      round: t.Optional(RoundSchema),
    }),
    detail: {
      tags: ["Admin · Colleges"],
      summary: "A college's closing ranks",
      description: "Every row for an Indian college (any status, drafts included), newest year first, then quota, category, PwD and round. `years` lists all years the college has, whatever the filters. 422 for a foreign college." + anyStaffNote,
    },
    response: { 200: t.Object({ items: t.Array(ClosingRankSchema), years: t.Array(t.Integer()) }), ...errorResponses(401, 403, 404, 422) },
  });

export const counsellingAdminRoutes = new Elysia()
  .use(staffGuard({ roles: ["EDITOR"] }))
  // ---- counselling bodies ----
  .post(
    "/admin/counselling-bodies",
    async ({ staff, body, set }) => {
      const b = await createBody(staff, body);
      set.status = 201;
      return { counsellingBody: b };
    },
    {
      body: CreateBodyBody,
      detail: { tags: ["Admin · Counselling"], summary: "Add a counselling body", description: "A STATE body needs its `stateId`; a CENTRAL one has none. 409 if the code is taken." + editorNote },
      response: { 201: t.Object({ counsellingBody: BodySchema }), ...errorResponses(401, 403, 409, 422) },
    },
  )
  .patch("/admin/counselling-bodies/:id", async ({ staff, params, body }) => ({ counsellingBody: await updateBody(staff, params.id, body) }), {
    params: idParam,
    body: UpdateBodyBody,
    detail: { tags: ["Admin · Counselling"], summary: "Edit a counselling body", description: "Send only the fields to change." + editorNote },
    response: { 200: t.Object({ counsellingBody: BodySchema }), ...errorResponses(401, 403, 404, 409, 422) },
  })
  .delete(
    "/admin/counselling-bodies/:id",
    async ({ staff, params }) => {
      await deleteBody(staff, params.id);
      return { ok: true as const };
    },
    {
      params: idParam,
      detail: { tags: ["Admin · Counselling"], summary: "Delete a counselling body", description: "Refused with 409 while any closing rank cites it." + editorNote },
      response: { 200: Ok, ...errorResponses(401, 403, 404, 409, 422) },
    },
  )
  // ---- closing ranks ----
  .post(
    "/admin/colleges/:id/closing-ranks",
    async ({ staff, params, body, set }) => {
      const res = await createClosingRank(staff, params.id, body);
      set.status = 201;
      return res;
    },
    {
      params: idParam,
      body: CreateClosingRankBody,
      detail: {
        tags: ["Admin · Colleges"],
        summary: "Add a closing rank",
        description:
          "One row: counselling body, year, quota, category, PwD, round and the closing All-India Rank, with its source. " +
          "The national category is worked out from `categoryLabel` (UR, GEN, OBC-NCL, BC, ...); a state category such as MBC is saved with `category` null and a warning, unless you send `category`. " +
          "Refused (422): a foreign college, a STATE quota from a central body, no source. 409 if the same year, body, quota, category label, PwD and round already exists. " +
          "`warnings` lists things worth a second look (e.g. a rank above the number of NEET candidates that year, or a later round much lower than an earlier one)." + editorNote,
      },
      response: { 201: ClosingRankWrite, ...errorResponses(401, 403, 404, 409, 422) },
    },
  )
  .patch("/admin/closing-ranks/:id", async ({ staff, params, body }) => updateClosingRank(staff, params.id, body), {
    params: idParam,
    body: UpdateClosingRankBody,
    detail: {
      tags: ["Admin · Colleges"],
      summary: "Edit a closing rank",
      description: "Send only the fields to change; the whole row is checked again. Changing `categoryLabel` without `category` works the category out again." + editorNote,
    },
    response: { 200: ClosingRankWrite, ...errorResponses(401, 403, 404, 409, 422) },
  })
  .delete(
    "/admin/closing-ranks/:id",
    async ({ staff, params }) => {
      await deleteClosingRank(staff, params.id);
      return { ok: true as const };
    },
    {
      params: idParam,
      detail: { tags: ["Admin · Colleges"], summary: "Delete a closing rank", description: "Removes the row (audited). The source stays." + editorNote },
      response: { 200: Ok, ...errorResponses(401, 403, 404, 422) },
    },
  );
