import type { TSchema } from "@sinclair/typebox";
import { t } from "elysia";
import { NmcAlertSchema, PublicOwnershipSchema } from "../college/college.public.schemas";

const nullable = <T extends TSchema>(s: T) => t.Union([s, t.Null()]);

const CompareCategory = t.Union([t.Literal("GENERAL"), t.Literal("EWS"), t.Literal("OBC"), t.Literal("SC"), t.Literal("ST")], {
  description: "Whose closing ranks the two closing-rank rows show: this category, General and Open to all seats. Default GENERAL.",
});

export const CompareQuery = t.Object({
  slugs: t.String({
    minLength: 1,
    maxLength: 400,
    description: "2 or 3 college slugs, separated by commas, e.g. `a-college,another-college`. Repeats are ignored. The share link of a comparison is just these slugs.",
  }),
  category: t.Optional(CompareCategory),
});

const CompareCollege = t.Object(
  {
    slug: t.String({ description: "The page is `/colleges/<slug>`" }),
    kind: t.Union([t.Literal("INDIA"), t.Literal("ABROAD")]),
    name: t.String(),
    shortName: nullable(t.String()),
    city: t.String(),
    state: nullable(t.Object({ slug: t.String(), name: t.String(), code: t.String() })),
    country: nullable(t.Object({ slug: t.String(), name: t.String() })),
    ownership: nullable(PublicOwnershipSchema),
    heroImageUrl: nullable(t.String()),
    detailLevel: t.Union([t.Literal("FULL"), t.Literal("BASIC")], {
      description: "BASIC = an Indian college whose details staff have not checked yet: fees, hospital and similar cells are empty. Show a \"details being checked\" note.",
    }),
    indexable: t.Boolean(),
    nmcAlert: NmcAlertSchema,
    dataCheckedAt: nullable(t.String({ format: "date-time", description: "The OLDEST check date among the facts shown for this college" })),
    sources: t.Array(
      t.Object({ purpose: t.String(), title: t.String(), publisher: nullable(t.String()), url: nullable(t.String()), checkedAt: t.String({ format: "date-time" }) }),
      { description: "\"Sources and dates\" for this college" },
    ),
  },
  { description: "A column of the comparison" },
);

const CompareRow = t.Object(
  {
    key: t.String({ description: "Stable name of the row, e.g. `totalCourseFeeInr`" }),
    label: t.String({ description: "The row's heading in plain words" }),
    group: t.Union([t.Literal("BASICS"), t.Literal("FEES"), t.Literal("COURSE"), t.Literal("RECOGNITION"), t.Literal("ADMISSION")], { description: "Section the row belongs to" }),
    unit: t.Union(
      [t.Literal("TEXT"), t.Literal("INR"), t.Literal("MONTHS"), t.Literal("YEARS"), t.Literal("COUNT"), t.Literal("BOOLEAN"), t.Literal("RANK"), t.Literal("STATUS"), t.Literal("YEAR")],
      { description: "How to show the values: INR = rupees, MONTHS / YEARS = durations, RANK = All-India Rank (lower is harder), STATUS = a code such as LISTED or MEETS, YEAR = a calendar year, BOOLEAN = yes / no" },
    ),
    appliesTo: t.Union([t.Literal("INDIA"), t.Literal("ABROAD"), t.Literal("BOTH")], { description: "Which kind of college the row is about" }),
    values: t.Array(t.Union([t.String(), t.Number(), t.Boolean(), t.Null()]), {
      description: "One value per college, in the same order as `colleges`. null = not recorded yet, or the row does not apply to that college. Show \"Not available yet\" for null; never read it as zero or \"no\".",
    }),
    differs: t.Boolean({
      description: "true when the colleges this row applies to do not all show the same value (a value next to null counts as different). Drives \"Show only what's different\" and the highlighting.",
    }),
  },
  { description: "A row of the comparison" },
);

export const CompareResponse = t.Object({
  colleges: t.Array(CompareCollege, { description: "In the order requested" }),
  notFound: t.Array(t.String(), { description: "Requested slugs that have no public page (they do not exist, or are drafts). The comparison still works while 2 or more colleges are found." }),
  rows: t.Array(CompareRow),
  closingRanks: t.Object(
    {
      year: nullable(t.Integer({ description: "The counselling year of the two closing-rank rows: the newest year any of these colleges has. A college without that year shows null." })),
      category: CompareCategory,
      note: t.String({ description: "How to read the closing-rank rows. Show it with them." }),
    },
    { description: "What the two closing-rank rows mean" },
  ),
  meta: t.Object({ disclaimer: t.Object({ key: t.String(), version: t.Integer(), text: t.String() }) }),
});
