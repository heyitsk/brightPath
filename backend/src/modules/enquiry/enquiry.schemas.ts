import { t } from "elysia";
import { CategorySchema } from "../neet/neet.schemas";
import { SCORE_MAX, SCORE_MIN } from "../neet/rank-engine";

// The schema checks only types and generous lengths. The real rules (name letters, Indian mobile,
// consent ticked) are checked in the service so every problem comes back at once, each in plain
// words next to its field ("Please fix 2 things below").

export const EnquirySourceSchema = t.Union(
  [
    t.Literal("FINDER_UNLOCK"),
    t.Literal("PREDICTOR"),
    t.Literal("COLLEGE_PAGE"),
    t.Literal("COMPARE"),
    t.Literal("CONTACT"),
    t.Literal("HEADER_CTA"),
    t.Literal("COUNTRY_PAGE"),
    t.Literal("STATE_PAGE"),
    t.Literal("FINDER"),
    t.Literal("HOME"),
  ],
  { description: "Where on the site the form was sent from. FINDER_UNLOCK is the College Finder's \"see all results\" form (it may need a phone code); FINDER is the call-back form on the same page; HOME is the form on the home page; HEADER_CTA is the \"Talk to a counsellor\" button in the header" },
);

const slugList = (what: string) =>
  t.Optional(t.Array(t.String({ maxLength: 120 }), { maxItems: 10, description: `${what} the student was looking at (slugs, at most 10). Slugs that are not live on the site are ignored` }));

export const EnquiryContextSchema = t.Object(
  {
    score: t.Optional(t.Integer({ minimum: SCORE_MIN, maximum: SCORE_MAX, description: "NEET score the student entered. The server works out the rank itself from this; a rank sent by the site is never used" })),
    category: t.Optional(CategorySchema),
    pwd: t.Optional(t.Boolean({ description: "PwD, as ticked in the predictor" })),
    budgetInr: t.Optional(t.Integer({ minimum: 0, maximum: 100_000_000, description: "Budget for the whole course in rupees" })),
    homeStateSlug: t.Optional(t.String({ maxLength: 80, description: "Home state slug, e.g. `karnataka`" })),
    studyPreference: t.Optional(t.Union([t.Literal("INDIA"), t.Literal("ABROAD"), t.Literal("BOTH")], { description: "Where the student wants to study" })),
    countrySlugs: slugList("Countries"),
    collegeSlugs: slugList("Colleges"),
    searchText: t.Optional(t.String({ maxLength: 200, description: "What the student typed into the Finder's search box" })),
  },
  { description: "What the student was doing on the site. Every part is optional and none of it can make the form fail, except a value of the wrong type" },
);

export const CreateEnquiryBody = t.Object({
  name: t.String({ maxLength: 200, description: "Student's (or parent's) name, 2 to 80 characters" }),
  phone: t.String({ maxLength: 30, description: "Indian mobile number. Spaces, dashes and a leading +91, 91 or 0 are fine: `98765 43210`, `+91-98765-43210`" }),
  city: t.Optional(t.String({ maxLength: 200, description: "City, 2 to 80 characters. Needed on every form except the Finder's unlock form with a confirmed number" })),
  consent: t.Boolean({ description: "The consent box (text: the `ENQUIRY_CONSENT` disclaimer). Must be true" }),
  source: EnquirySourceSchema,
  message: t.Optional(t.String({ maxLength: 2000, description: "Contact page only: the student's message, at most 1000 characters" })),
  pageUrl: t.Optional(t.String({ maxLength: 500, description: "The page the form was on: a path such as `/colleges/xyz` or a full https:// address. Ignored if it is neither" })),
  context: t.Optional(EnquiryContextSchema),
  website: t.Optional(t.String({ maxLength: 500, description: "Leave empty. A hidden field that people never see and only bots fill in; hide it with CSS, not `type=hidden`" })),
});

export const EnquiryReceivedSchema = t.Object(
  {
    enquiryId: t.String({ format: "uuid", description: "Quote it if the student calls about this enquiry" }),
    receivedAt: t.String({ format: "date-time" }),
    alreadyReceived: t.Boolean({ description: "True when this is an answer to a repeat of an enquiry we already have (a double-click, the same number again within minutes, or more than 3 in a day). Show the same \"received\" message either way" }),
    unlockToken: t.Union([t.String(), t.Null()], { description: "Null while phone codes are in force and this request had no `X-Phone-Proof`. Send it as the `X-Unlock-Token` header to the College Finder to see every result. Keep it in the browser (e.g. localStorage) until `unlockExpiresAt`" }),
    unlockExpiresAt: t.Union([t.String({ format: "date-time" }), t.Null()], { description: "The token stops working after this (30 days). Null when there is no token" }),
  },
  { description: "The enquiry is saved. Counsellors are alerted in the background; the student never waits for that" },
);
