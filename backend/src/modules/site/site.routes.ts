import { Elysia, t } from "elysia";
import { errorResponses } from "../../lib/errors";
import { sendCacheable } from "../../lib/http-cache";
import { getPublicSiteConfigWithFeatured } from "./site.service";
import { CollegeCardSchema } from "../college/college.public.schemas";

const NullableText = (description: string) => t.Union([t.String(), t.Null()], { description });

export const siteRoutes = new Elysia({ prefix: "/site", tags: ["Site"] }).get(
  "/config",
  async (ctx) => sendCacheable(ctx, await getPublicSiteConfigWithFeatured(), { maxAgeSec: 60, staleWhileRevalidateSec: 300 }),
  {
    detail: {
      summary: "Site configuration",
      description:
        "Everything the frontend needs on every page, in one cacheable call: brand name, contact details and company legal name and registration details for the footer (null until the owner adds them), " +
        "the finder's free-results count, and the current disclaimer texts. " +
        "Disclaimer `version` 0 means the built-in default is in use. Supports `ETag` / `If-None-Match` (answers 304 with an empty body when unchanged).",
    },
    response: {
      200: t.Object(
        {
          site: t.Object(
            {
              publicLaunched: t.Boolean({
                description:
                  "false while staff are still entering data: show a 'coming soon' page instead of the public pages, and keep the staff admin working. " +
                  "The public API routes stay open either way (they only ever return ready or published data).",
              }),
            },
            { description: "Whether the public website is open. An admin switches it with the setting site.publicLaunched." },
          ),
          brand: t.Object({ name: NullableText("Brand name, null until decided. The UI shows a placeholder.") }),
          contact: t.Object({
            phone: NullableText("Business phone (call + WhatsApp)"),
            whatsapp: NullableText("WhatsApp number if different from phone"),
            email: NullableText("Business email"),
            officeAddress: NullableText("Office address"),
            callbackHours: NullableText("Counsellor call-back hours"),
          }),
          company: t.Object(
            {
              legalName: NullableText("Registered legal name of the company for the footer, null until added"),
              registrationDetails: NullableText("Registration details for the footer (for example CIN and GSTIN) as one line of text, null until added"),
            },
            { description: "Company details for the footer, editable by an admin as the settings company.legalName and company.registrationDetails" },
          ),
          finder: t.Object({
            freeResultsPerGroup: t.Integer({ description: "India and abroad results shown before the student leaves their details" }),
            phoneOtp: t.Boolean({ description: "True = the unlock form must confirm the mobile number with a code (`POST /enquiries/otp/send`, then `/verify`) before `POST /enquiries`" }),
          }),
          hero: t.Object(
            {
              headline: NullableText("Homepage hero headline. null = use the site's built-in headline."),
              subtext: NullableText("Text under the hero headline. null = use the site's built-in text."),
            },
            { description: "Homepage hero text, editable by an admin" },
          ),
          announcement: t.Union(
            [
              t.Object({
                id: t.String({ description: "Changes whenever the wording or link changes. Use it to remember that a visitor dismissed THIS announcement." }),
                text: t.String(),
                linkLabel: NullableText("Link text, null when the strip has no link"),
                linkUrl: NullableText("A full https:// address or a path on this site (starts with /); null when the strip has no link"),
              }),
              t.Null(),
            ],
            { description: "The announcement strip to show right now, or null when there is none (off, scheduled, expired or empty)" },
          ),
          featured: t.Object(
            {
              countries: t.Array(
                t.Object({ slug: t.String(), name: t.String(), isoCode: t.String(), liveCollegeCount: t.Integer({ description: "Colleges live on the site in this country" }) }),
                { description: "Featured countries in the admin's order; only live countries" },
              ),
              colleges: t.Array(CollegeCardSchema, { description: "Featured colleges in the admin's order, as the same cards as `GET /colleges`; only colleges live on the site" }),
            },
            { description: "Homepage featured countries and colleges, chosen by an admin. Empty lists until set." },
          ),
          disclaimers: t.Record(
            t.String({ description: "Disclaimer key: NOT_GUARANTEED, FOREIGN_COLLEGES_NMC, ENQUIRY_CONSENT" }),
            t.Object({
              version: t.Integer({ description: "0 = built-in default" }),
              text: t.String({ description: "The wording to show, exactly as written" }),
            }),
            { description: "Current disclaimer texts by key" },
          ),
        },
        { description: "Public site configuration" },
      ),
      ...errorResponses(429),
    },
  },
);
