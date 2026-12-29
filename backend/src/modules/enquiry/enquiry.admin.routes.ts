import { Elysia, t } from "elysia";
import { AppError, errorResponses } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { staffGuard } from "../../plugins/auth";
import { anonymiseEnquiries, samePhoneIds } from "./enquiry.anonymise";
import { addNote, enquiryStats, getEnquiry, listDeliveries, listEnquiries, retryDelivery, retryFailed, updateEnquiry } from "./enquiry.admin.service";
import { StaffRoleSchema } from "../staff/staff.schemas";
import { EnquirySourceSchema } from "./enquiry.schemas";

// The admin enquiry screens (plan step 6c). Counsellors work enquiries; EDITORs (content staff)
// have no access (D-252). Anonymising is ADMIN only.

const note = " For COUNSELLOR and ADMIN (EDITOR gets 403). Writes need the `X-BP-Admin: 1` header.";

const uuid = t.String({ format: "uuid" });
const iso = t.String({ format: "date-time" });
const idParam = t.Object({ id: uuid });
const nullable = <T extends Parameters<typeof t.Union>[0][number]>(s: T) => t.Union([s, t.Null()]);

const StatusSchema = t.Union(
  [t.Literal("NEW"), t.Literal("CONTACTED"), t.Literal("CALLBACK_SCHEDULED"), t.Literal("CLOSED_WON"), t.Literal("CLOSED_LOST"), t.Literal("SPAM")],
  { description: "NEW = nobody has called yet; CONTACTED; CALLBACK_SCHEDULED; CLOSED_WON = the student joined; CLOSED_LOST; SPAM" },
);
const ChannelSchema = t.Union([t.Literal("GOOGLE_SHEET"), t.Literal("EMAIL")]);
const DeliveryStatusSchema = t.Union([t.Literal("PENDING"), t.Literal("SENT"), t.Literal("FAILED")], {
  description: "PENDING = waiting or being retried (also while the channel is not set up yet); SENT; FAILED = every retry failed, or the provider refused for good",
});
const person = nullable(t.Object({ id: uuid, name: t.String() }));
const rankSummary = nullable(t.String({ description: "Score, category and the rank the server worked out, in one line, e.g. \"Score 600, OBC. AIR 15 to 44 (NEET 2024); OBC rank 6 to 15.\"" }));

const ListRowSchema = t.Object({
  id: uuid,
  receivedAt: iso,
  name: t.String({ description: "\"Anonymised\" once anonymised" }),
  phoneMasked: nullable(t.String({ description: "e.g. `+91 98xxxxx210`; the full number is on the detail page" })),
  phoneVerified: t.Boolean({ description: "The student confirmed the number with a code sent by SMS (College Finder unlock form only)" }),
  city: nullable(t.String()),
  source: EnquirySourceSchema,
  status: StatusSchema,
  assignedTo: person,
  rankSummary,
  isRepeat: t.Boolean({ description: "The same phone sent an earlier enquiry" }),
  anonymised: t.Boolean(),
  deliveries: t.Array(t.Object({ channel: ChannelSchema, status: DeliveryStatusSchema }), { description: "For the Sheet and email badges" }),
});

const NoteSchema = t.Object({ id: uuid, body: t.String(), createdAt: iso, author: t.Union([t.Object({ id: uuid, name: t.String() }), t.Null()], { description: "Null if the staff account was deleted" }) });

const DetailSchema = t.Object({
  id: uuid,
  receivedAt: iso,
  updatedAt: iso,
  name: t.String(),
  phone: nullable(t.String({ description: "+91XXXXXXXXXX; null once anonymised" })),
  phoneVerifiedAt: nullable(t.String({ format: "date-time", description: "When the student confirmed the number with a code sent by SMS; null = never" })),
  city: nullable(t.String()),
  message: nullable(t.String({ description: "Contact page only" })),
  source: EnquirySourceSchema,
  status: StatusSchema,
  assignedTo: person,
  rankSummary,
  context: t.Record(t.String(), t.Unknown(), {
    description: "What the student was looking at: `score`, `category`, `pwd`, `rank` (worked out by the server), `rankNote`, `budgetInr`, `homeStateSlug`, `studyPreference`, `countrySlugs`, `collegeSlugs`, `searchText`. Every part may be missing",
  }),
  pageUrl: nullable(t.String()),
  userAgent: nullable(t.String()),
  consent: t.Object({ textVersion: t.Integer({ description: "Version of the ENQUIRY_CONSENT disclaimer the student agreed to (0 = the built-in text)" }), at: iso }),
  isRepeat: t.Boolean(),
  repeatOfId: nullable(uuid),
  anonymisedAt: nullable(iso),
  deliveries: t.Array(
    t.Object({
      id: uuid,
      channel: ChannelSchema,
      status: DeliveryStatusSchema,
      attempts: t.Integer(),
      lastError: nullable(t.String({ description: "Why the last attempt failed, or \"Not set up yet: …\"" })),
      sentAt: nullable(iso),
      externalRef: nullable(t.String({ description: "The Sheet range written, or the email id" })),
      updatedAt: iso,
    }),
  ),
  notes: t.Array(NoteSchema, { description: "Newest first" }),
  samePhone: t.Array(t.Object({ id: uuid, receivedAt: iso, source: EnquirySourceSchema, status: StatusSchema }), { description: "Other enquiries from the same phone, newest first (at most 20)" }),
});

const ChannelStateSchema = t.Object({ channel: ChannelSchema, ready: t.Boolean(), reason: nullable(t.String({ description: "Why it cannot send yet, in plain words" })) });

export const enquiryAdminRoutes = new Elysia({ tags: ["Admin · Enquiries"] })
  .use(staffGuard({ roles: ["COUNSELLOR"] }))
  .get("/admin/enquiries/stats", () => enquiryStats(), {
    detail: {
      summary: "Enquiry numbers for badges",
      description: "NEW enquiries (in total and in the last 24 hours), the count in every status, failed deliveries, and whether the Sheet and email are set up (with the reason when not)." + note,
    },
    response: {
      200: t.Object({
        new: t.Integer(),
        newLast24h: t.Integer(),
        byStatus: t.Record(t.String(), t.Integer(), { description: "Count per status" }),
        failedDeliveries: t.Integer({ description: "Deliveries that gave up (anonymised enquiries are not counted)" }),
        channels: t.Array(ChannelStateSchema),
        phoneOtp: t.Object(
          { switchedOn: t.Boolean(), inForce: t.Boolean(), reason: nullable(t.String({ description: "Why codes cannot be sent yet, in plain words" })) },
          { description: "Phone codes for the College Finder. `switchedOn` but not `inForce` = the Finder unlocks without a code: warn staff" },
        ),
      }),
      ...errorResponses(401, 403),
    },
  })
  .get(
    "/admin/staff-options",
    async () => ({
      items: await prisma.staffUser.findMany({ where: { isActive: true }, select: { id: true, name: true, role: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    }),
    {
      detail: {
        summary: "Staff to assign enquiries to",
        description: "Active staff accounts (id, name, role), by name, for the enquiry assignee dropdown. No emails or other account details; the full staff list (`/admin/users`) stays ADMIN only." + note,
      },
      response: {
        200: t.Object({ items: t.Array(t.Object({ id: uuid, name: t.String(), role: StaffRoleSchema })) }),
        ...errorResponses(401, 403),
      },
    },
  )
  .get("/admin/enquiries", ({ staff, query }) => listEnquiries(staff, query), {
    query: t.Object({
      status: t.Optional(StatusSchema),
      source: t.Optional(EnquirySourceSchema),
      assignee: t.Optional(t.String({ maxLength: 40, description: "`me`, `none` (not assigned) or a staff id" })),
      from: t.Optional(t.String({ maxLength: 40, description: "Received on or after: a date (`2026-12-01`, India time) or a date-time" })),
      to: t.Optional(t.String({ maxLength: 40, description: "Received on or before: a date (the whole day, India time) or a date-time" })),
      isRepeat: t.Optional(t.Boolean()),
      deliveryFailed: t.Optional(t.Boolean({ description: "True = only enquiries with a failed Sheet or email delivery" })),
      q: t.Optional(t.String({ maxLength: 80, description: "A name (part of it), or the last 4 or more digits of the phone" })),
      limit: t.Optional(t.Integer({ minimum: 1, maximum: 100, description: "Page size (default 25)" })),
      cursor: t.Optional(t.String({ maxLength: 200, description: "`nextCursor` from the previous page" })),
    }),
    detail: {
      summary: "List enquiries",
      description: "Newest first. The phone is masked here. `counts` gives the number in every status for the same filters (except the status itself), for the tab labels." + note,
    },
    response: {
      200: t.Object({ items: t.Array(ListRowSchema), nextCursor: nullable(t.String()), counts: t.Record(t.String(), t.Integer()) }),
      ...errorResponses(401, 403, 422),
    },
  })
  .get("/admin/enquiries/:id", async ({ staff, params }) => ({ enquiry: await getEnquiry(staff, params.id) }), {
    params: idParam,
    detail: {
      summary: "Get an enquiry",
      description: "Everything about one enquiry: the full phone, context, deliveries, notes and other enquiries from the same phone. Opening it is written to the audit log (`enquiry.view`), because it shows personal data." + note,
    },
    response: { 200: t.Object({ enquiry: DetailSchema }), ...errorResponses(401, 403, 404, 422) },
  })
  .patch("/admin/enquiries/:id", async ({ staff, params, body }) => ({ enquiry: await updateEnquiry(staff, params.id, body) }), {
    params: idParam,
    body: t.Object(
      {
        status: t.Optional(StatusSchema),
        assignedToId: t.Optional(t.Union([uuid, t.Null()], { description: "Any active staff member; null = nobody" })),
      },
      { minProperties: 1 },
    ),
    detail: { summary: "Change an enquiry's status or assignee", description: "Assignment is for information: every counsellor still sees every enquiry. Audited." + note },
    response: { 200: t.Object({ enquiry: DetailSchema }), ...errorResponses(401, 403, 404, 422) },
  })
  .post("/admin/enquiries/:id/notes", async ({ staff, params, body, set }) => {
    set.status = 201;
    return { note: await addNote(staff, params.id, body.body) };
  }, {
    params: idParam,
    body: t.Object({ body: t.String({ maxLength: 2000, description: "The note, 1 to 2000 characters" }) }),
    detail: { summary: "Add a note to an enquiry", description: "Notes cannot be edited or deleted. 409 on an anonymised enquiry. Audited (without the text)." + note },
    response: { 201: t.Object({ note: NoteSchema }), ...errorResponses(401, 403, 404, 409, 422) },
  })
  .get("/admin/enquiry-deliveries", ({ query }) => listDeliveries(query), {
    query: t.Object({
      status: t.Optional({ ...DeliveryStatusSchema, description: "Default FAILED" }),
      channel: t.Optional(ChannelSchema),
      limit: t.Optional(t.Integer({ minimum: 1, maximum: 100, description: "Page size (default 50)" })),
      cursor: t.Optional(t.String({ format: "uuid", description: "`nextCursor` from the previous page" })),
    }),
    detail: { summary: "List enquiry deliveries", description: "The failed-deliveries screen: newest first, with the provider's last answer. Anonymised enquiries are left out." + note },
    response: {
      200: t.Object({
        items: t.Array(
          t.Object({
            id: uuid,
            channel: ChannelSchema,
            status: DeliveryStatusSchema,
            attempts: t.Integer(),
            lastError: nullable(t.String()),
            updatedAt: iso,
            enquiry: t.Object({ id: uuid, name: t.String(), receivedAt: iso }),
          }),
        ),
        nextCursor: nullable(t.String()),
      }),
      ...errorResponses(401, 403, 422),
    },
  })
  .post("/admin/enquiry-deliveries/retry-failed", ({ staff }) => retryFailed(staff), {
    detail: { summary: "Send every failed delivery again", description: "Resets every FAILED delivery (up to 1000) to PENDING and queues it. Fix the setting that made them fail first. Audited as one entry." + note },
    response: { 200: t.Object({ retried: t.Integer(), queued: t.Boolean({ description: "False if the queue did not answer; the sweep sends them within 10 minutes" }) }), ...errorResponses(401, 403) },
  })
  .post("/admin/enquiry-deliveries/:id/retry", ({ staff, params }) => retryDelivery(staff, params.id), {
    params: idParam,
    detail: { summary: "Send one delivery again", description: "Resets it to PENDING with a fresh set of retries and queues it. 409 if it was already sent or the enquiry was anonymised. Audited." + note },
    response: { 200: t.Object({ queued: t.Boolean({ description: "False if the queue did not answer; the sweep sends it within 10 minutes" }) }), ...errorResponses(401, 403, 404, 409, 422) },
  });

export const enquiryAnonymiseRoutes = new Elysia({ tags: ["Admin · Enquiries"] })
  .use(staffGuard({ adminOnly: true }))
  .post(
    "/admin/enquiries/:id/anonymise",
    async ({ staff, params }) => {
      const ids = await samePhoneIds(params.id);
      if (!ids) throw AppError.notFound("We could not find that enquiry.");
      return anonymiseEnquiries(ids, staff);
    },
    {
      params: idParam,
      detail: {
        summary: "Anonymise a student's enquiries",
        description:
          "For a student who asks to be erased. Anonymises this enquiry **and every other enquiry from the same phone**: the name becomes \"Anonymised\"; phone, city, message, IP hash, browser, page and the Finder search text are cleared; notes are deleted. Source, dates, status, score and rank are kept for counts. Deliveries not yet sent are cancelled, and the student's row in the Google Sheet is blanked by a background job (found by enquiry id). An alert email already sent cannot be recalled. Cannot be undone. Audited per enquiry. ADMIN only.",
      },
      response: {
        200: t.Object({
          anonymised: t.Integer({ description: "Enquiries anonymised now (0 if they all already were)" }),
          sheetRows: t.Object({ queued: t.Integer(), notQueued: t.Integer({ description: "Rows whose clean-up could not be queued: clear them in the Sheet by hand" }) }),
        }),
        ...errorResponses(401, 403, 404, 422),
      },
    },
  );
