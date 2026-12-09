import { t } from "elysia";
import { dateInput } from "../reference/reference.schemas";

const uuid = t.String({ format: "uuid" });
const iso = t.String({ format: "date-time" });
const nullable = <T extends Parameters<typeof t.Union>[0][number]>(s: T, description?: string) => t.Union([s, t.Null()], description ? { description } : {});

export const LevelSchema = t.Union([t.Literal("CENTRAL"), t.Literal("STATE")], { description: "CENTRAL = MCC and other national counselling. STATE = a state's own counselling." });

export const QuotaSchema = t.Union(
  [t.Literal("ALL_INDIA"), t.Literal("STATE"), t.Literal("MANAGEMENT"), t.Literal("NRI"), t.Literal("DEEMED"), t.Literal("CENTRAL_INSTITUTE"), t.Literal("ESIC"), t.Literal("OTHER")],
  { description: "ALL_INDIA = 15% All-India quota (MCC). STATE = 85% state quota. CENTRAL_INSTITUTE = AIIMS, JIPMER, central universities. ESIC = insured-persons quota. OTHER = see `quotaLabel`." },
);

export const CategorySchema = t.Union([t.Literal("GENERAL"), t.Literal("EWS"), t.Literal("OBC"), t.Literal("SC"), t.Literal("ST"), t.Literal("OPEN")], {
  description: "One of the 5 national categories, the ones the College Finder compares against, or OPEN: the seat has no category and is open to every student (deemed and private seats)",
});

export const RoundSchema = t.Union([t.Literal("ROUND_1"), t.Literal("ROUND_2"), t.Literal("ROUND_3"), t.Literal("MOP_UP"), t.Literal("STRAY"), t.Literal("SPECIAL_STRAY")], {
  description: "SPECIAL_STRAY = MCC's special stray vacancy round, after the stray round",
});

// ---- counselling bodies ----

export const BodySchema = t.Object(
  {
    id: uuid,
    code: t.String({ description: 'Short code used in uploads, e.g. "MCC" or "UP-DGME"' }),
    name: t.String(),
    level: LevelSchema,
    state: nullable(t.Object({ id: uuid, slug: t.String(), name: t.String() }), "The state, for a STATE body"),
    website: nullable(t.String()),
    closingRankCount: t.Integer({ description: "Closing-rank rows that cite this body (it cannot be deleted while above 0)" }),
    createdAt: iso,
    updatedAt: iso,
  },
  { description: "An authority that runs MBBS counselling and publishes allotment lists" },
);

const codeField = t.String({ minLength: 2, maxLength: 30, description: "2 to 30 letters, digits or hyphens; stored upper case" });
const websiteField = nullable(t.String({ maxLength: 500, pattern: "^https?://\\S+$" }), "Official website, starting with https://");

export const CreateBodyBody = t.Object({
  code: codeField,
  name: t.String({ minLength: 1, maxLength: 200 }),
  level: LevelSchema,
  stateId: t.Optional(nullable(uuid, "Required for a STATE body, empty for a CENTRAL one")),
  website: t.Optional(websiteField),
});

export const UpdateBodyBody = t.Object({
  code: t.Optional(codeField),
  name: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  level: t.Optional(LevelSchema),
  stateId: t.Optional(nullable(uuid)),
  website: t.Optional(websiteField),
});

// ---- closing ranks (admin) ----

const rankFields = {
  counsellingBodyId: uuid,
  year: t.Integer({ minimum: 2015, maximum: 2100, description: "Counselling year (the NEET year), e.g. 2025" }),
  quota: QuotaSchema,
  quotaLabel: t.Optional(nullable(t.String({ maxLength: 120 }), "The list's own name for the quota. Required when quota is OTHER.")),
  category: t.Optional(nullable(CategorySchema, "Leave out to work it out from `categoryLabel`. null = not one of the 5 national categories (shown on the page, skipped by the Finder).")),
  categoryLabel: t.String({ minLength: 1, maxLength: 60, description: 'The category exactly as the list shows it, e.g. "OBC", "UR", "MBC/DNC", "SC-PwD", or "Open to all" when the seat has no category. A PwD marker sets `isPwd` unless `isPwd` is sent.' }),
  isPwd: t.Optional(t.Boolean({ description: "Seat reserved for persons with disabilities" })),
  round: RoundSchema,
  closingRank: t.Integer({ minimum: 1, maximum: 5_000_000, description: "All-India Rank of the last seat allotted (required)" }),
  closingScore: t.Optional(nullable(t.Integer({ minimum: -180, maximum: 720 }), "NEET marks of that last seat, if the list gives them")),
  stateRank: t.Optional(nullable(t.Integer({ minimum: 1, maximum: 5_000_000 }), "State merit rank of that last seat, if the list gives it")),
  seats: t.Optional(nullable(t.Integer({ minimum: 0, maximum: 10_000 }), "Seats in this quota and category, if known")),
  sourceId: t.Optional(nullable(uuid, "The official list this comes from (see `/admin/sources`). Or send `source` instead.")),
  source: t.Optional(nullable(
    t.Object({ url: t.String({ maxLength: 1000 }), title: t.Optional(nullable(t.String({ maxLength: 200 }))) }),
    "Web address of the official list; reused if already in the sources list, otherwise added on save",
  )),
  checkedAt: t.Optional(nullable(dateInput, "When the figure was checked against the source (default today; not in the future)")),
};

export const CreateClosingRankBody = t.Object(rankFields, { description: "One closing rank. A source is required." });

export const UpdateClosingRankBody = t.Partial(t.Object(rankFields), { description: "Only the fields to change" });

export const ClosingRankSchema = t.Object({
  id: uuid,
  collegeId: uuid,
  year: t.Integer(),
  counsellingBody: t.Object({ id: uuid, code: t.String(), name: t.String(), level: LevelSchema }),
  quota: QuotaSchema,
  quotaLabel: nullable(t.String()),
  category: nullable(CategorySchema, "null = not one of the 5 national categories"),
  categoryLabel: t.String(),
  isPwd: t.Boolean(),
  round: RoundSchema,
  closingRank: t.Integer({ description: "All-India Rank of the last seat allotted" }),
  closingScore: nullable(t.Integer()),
  stateRank: nullable(t.Integer()),
  seats: nullable(t.Integer()),
  source: t.Object({ id: uuid, title: t.String(), url: nullable(t.String()) }),
  checkedAt: iso,
  createdAt: iso,
  updatedAt: iso,
});

export const ClosingRankWrite = t.Object({
  closingRank: ClosingRankSchema,
  warnings: t.Array(t.String(), { description: "Saved, but worth a look: e.g. a category the Finder cannot use, or a rank that looks like a typo" }),
});

// ---- public ----

export const PublicClosingRanksSchema = t.Object({
  college: t.Object({ slug: t.String(), name: t.String() }),
  years: t.Array(t.Integer(), { description: "Every year with closing ranks, newest first (not narrowed by the filters)" }),
  rows: t.Array(
    t.Object({
      year: t.Integer(),
      counsellingBody: t.Object({ code: t.String(), name: t.String() }),
      quota: QuotaSchema,
      quotaLabel: nullable(t.String(), "The list's own name for the quota, when it says more than `quota`"),
      category: nullable(CategorySchema, "null = a state category that is not one of the 5 national ones; show `categoryLabel`"),
      categoryLabel: t.String({ description: "The category as the official list shows it" }),
      isPwd: t.Boolean(),
      round: RoundSchema,
      closingRank: t.Integer({ description: "All-India Rank of the last seat allotted. Lower = harder." }),
      closingScore: nullable(t.Integer({ description: "NEET marks of that last seat" })),
      stateRank: nullable(t.Integer()),
      seats: nullable(t.Integer()),
      source: t.Object({ title: t.String(), url: nullable(t.String()) }),
      checkedAt: iso,
    }),
    { description: "Newest year first, then quota, category and round" },
  ),
  lastCheckedAt: nullable(iso, "The OLDEST check date among the rows shown; null when there are none"),
  definition: t.String({ description: "One line explaining a closing rank, to show with the table" }),
  meta: t.Object({ disclaimer: t.Object({ key: t.String(), version: t.Integer(), text: t.String({ description: "Show next to the table, exactly as written" }) }) }),
});
