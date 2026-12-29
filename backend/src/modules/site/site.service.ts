import { Value } from "@sinclair/typebox/value";
import { audit, type AuditActor } from "../../lib/audit";
import { cached, invalidate } from "../../lib/cache";
import { AppError, type FieldError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { DISCLAIMER_DEFS, DISCLAIMER_DEFS_BY_KEY } from "./disclaimers";
import { cleanText, publicAnnouncement, stripId, stripStatus, type StripValues } from "./site.homepage";
import { otpNotReadyReason, PHONE_OTP_SETTING } from "../enquiry/otp";
import { SETTINGS, SETTINGS_BY_KEY, describeExpectedValue } from "./settings.registry";
import { featuredAdminView, featuredProblems, publicFeatured } from "../content/featured.service";

const NS = "site";

// ---- settings --------------------------------------------------------------------------

export async function getAllSettings() {
  const rows = await prisma.siteSetting.findMany();
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return SETTINGS.map((def) => {
    const row = byKey.get(def.key);
    return {
      key: def.key,
      description: def.description,
      isPublic: def.isPublic,
      value: row ? row.value : def.default,
      default: def.default,
      isDefault: !row,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  });
}

/** Typed read for other modules (finder, enquiries, ...). Falls back to the registry default. */
export async function getSetting<T>(key: string): Promise<T> {
  const def = SETTINGS_BY_KEY.get(key);
  if (!def) throw new Error(`Unknown setting ${key}`);
  const row = await prisma.siteSetting.findUnique({ where: { key } });
  return (row ? row.value : def.default) as T;
}

export async function updateSetting(actor: AuditActor, key: string, value: unknown) {
  const def = SETTINGS_BY_KEY.get(key);
  if (!def) throw AppError.notFound(`There is no setting called "${key}".`);
  if (!Value.Check(def.schema, value)) {
    throw AppError.invalid("Please fix 1 thing below.", [{ path: "value", message: describeExpectedValue(def) }]);
  }
  const refused = def.refuse?.(value);
  if (refused) throw AppError.invalid("Please fix 1 thing below.", [{ path: "value", message: refused }]);
  const before = await prisma.siteSetting.findUnique({ where: { key } });
  await prisma.$transaction(async (tx) => {
    await tx.siteSetting.upsert({ where: { key }, create: { key, value: value as never, updatedById: actor.id }, update: { value: value as never, updatedById: actor.id } });
    await audit(tx, { actor, action: "setting.update", entityType: "SiteSetting", entityId: key, before: { value: before ? before.value : def.default }, after: { value } });
  });
  await invalidate(NS);
  return (await getAllSettings()).find((s) => s.key === key)!;
}

// ---- disclaimers -----------------------------------------------------------------------

export interface ActiveDisclaimer {
  key: string;
  version: number;
  text: string;
}

export async function getActiveDisclaimers(): Promise<Record<string, ActiveDisclaimer>> {
  const rows = await prisma.disclaimer.findMany({ orderBy: [{ key: "asc" }, { version: "desc" }] });
  const out: Record<string, ActiveDisclaimer> = {};
  for (const d of DISCLAIMER_DEFS) out[d.key] = { key: d.key, version: 0, text: d.text }; // version 0 = built-in fallback
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.key)) continue; // rows are newest-first, first seen = active
    seen.add(r.key);
    out[r.key] = { key: r.key, version: r.version, text: r.text };
  }
  return out;
}

export async function getDisclaimerAdminView() {
  const rows = await prisma.disclaimer.findMany({ orderBy: [{ key: "asc" }, { version: "desc" }] });
  return DISCLAIMER_DEFS.map((def) => {
    const history = rows.filter((r) => r.key === def.key).map((r) => ({ version: r.version, text: r.text, createdAt: r.createdAt.toISOString() }));
    const active = history[0];
    return {
      key: def.key,
      description: def.description,
      version: active?.version ?? 0,
      text: active?.text ?? def.text,
      isBuiltIn: !active,
      history,
    };
  });
}

/** Adds a new version (never edits an old one) so what students saw can always be reconstructed. */
export async function publishDisclaimer(actor: AuditActor, key: string, text: string) {
  const def = DISCLAIMER_DEFS_BY_KEY.get(key);
  if (!def) throw AppError.notFound(`There is no disclaimer called "${key}".`);
  const trimmed = text.trim();
  const before = (await getActiveDisclaimers())[key]!;
  if (trimmed === before.text) throw AppError.conflict("This is the same as the current text.");

  await prisma.$transaction(async (tx) => {
    const latest = await tx.disclaimer.findFirst({ where: { key }, orderBy: { version: "desc" } });
    const version = (latest?.version ?? 0) + 1;
    await tx.disclaimer.create({ data: { key, version, text: trimmed, createdById: actor.id } });
    await audit(tx, { actor, action: "disclaimer.publish", entityType: "Disclaimer", entityId: key, before: { version: before.version, text: before.text }, after: { version, text: trimmed } });
  });
  await invalidate(NS);
  return (await getDisclaimerAdminView()).find((d) => d.key === key)!;
}

// ---- homepage: hero text and announcement strip ---------------------------------------------

type SettingRow = Awaited<ReturnType<typeof getAllSettings>>[number];
const val = <T>(rows: SettingRow[], key: string) => rows.find((r) => r.key === key)!.value as T;

function stripFrom(rows: SettingRow[]): StripValues {
  return {
    text: val<string | null>(rows, "announcement.text"),
    linkLabel: val<string | null>(rows, "announcement.linkLabel"),
    linkUrl: val<string | null>(rows, "announcement.linkUrl"),
    isActive: val<boolean>(rows, "announcement.isActive"),
    showFrom: val<string | null>(rows, "announcement.showFrom"),
    showUntil: val<string | null>(rows, "announcement.showUntil"),
  };
}

export async function getHomepage() {
  const rows = await getAllSettings();
  const strip = stripFrom(rows);
  return {
    hero: { headline: val<string | null>(rows, "hero.headline"), subtext: val<string | null>(rows, "hero.subtext") },
    announcement: { ...strip, status: stripStatus(strip, new Date()), id: stripId(strip) },
    ...(await featuredAdminView(val<string[]>(rows, "home.featuredCountries"), val<string[]>(rows, "home.featuredColleges"))),
  };
}

export interface HomepagePatch {
  hero?: { headline?: string | null; subtext?: string | null };
  announcement?: { text?: string | null; linkLabel?: string | null; linkUrl?: string | null; isActive?: boolean; showFrom?: string | null; showUntil?: string | null };
  /** Ordered country slugs (replaces the list). */
  featuredCountries?: string[];
  /** Ordered college slugs (replaces the list). */
  featuredColleges?: string[];
}

/**
 * Edits the hero text and/or the announcement strip in one step: all or nothing. Send only what changes; `null` or empty text clears a field.
 * Beyond each field's own rules it checks the rules between fields (a strip cannot be on without text, a link needs both its text and address,
 * the end must be after the start). The cross-field checks apply only to the strip, and only when the strip is part of the request.
 */
export async function updateHomepage(actor: AuditActor, patch: HomepagePatch) {
  const touched = Object.entries({ ...(patch.hero ?? {}), ...(patch.announcement ?? {}) }).some(([, v]) => v !== undefined)
    || patch.featuredCountries !== undefined || patch.featuredColleges !== undefined;
  if (!touched) throw AppError.invalid("Nothing to change. Send at least one field.");

  const rows = await getAllSettings();
  const wanted = new Map<string, unknown>();
  const put = (key: string, raw: unknown) => { if (raw !== undefined) wanted.set(key, typeof raw === "string" ? cleanText(raw) : raw); };
  put("hero.headline", patch.hero?.headline);
  put("hero.subtext", patch.hero?.subtext);
  for (const k of ["text", "linkLabel", "linkUrl", "isActive", "showFrom", "showUntil"] as const) put(`announcement.${k}`, patch.announcement?.[k]);
  if (patch.featuredCountries !== undefined) wanted.set("home.featuredCountries", patch.featuredCountries.map((x) => x.trim().toLowerCase()));
  if (patch.featuredColleges !== undefined) wanted.set("home.featuredColleges", patch.featuredColleges.map((x) => x.trim().toLowerCase()));

  const errors: FieldError[] = [];
  for (const [key, value] of wanted) {
    const def = SETTINGS_BY_KEY.get(key)!;
    if (!Value.Check(def.schema, value)) errors.push({ path: key, message: describeExpectedValue(def) });
  }
  for (const kind of ["featuredCountries", "featuredColleges"] as const) {
    const list = wanted.get(`home.${kind}`) as string[] | undefined;
    if (list) errors.push(...(await featuredProblems(kind, list)));
  }
  if (errors.length) throw AppError.invalid(errors.length === 1 ? "Please fix 1 thing below." : `Please fix ${errors.length} things below.`, errors);

  if (patch.announcement) {
    const merged: StripValues = { ...stripFrom(rows) };
    for (const k of ["text", "linkLabel", "linkUrl", "isActive", "showFrom", "showUntil"] as const) {
      if (wanted.has(`announcement.${k}`)) (merged as unknown as Record<string, unknown>)[k] = wanted.get(`announcement.${k}`);
    }
    if (merged.isActive && !merged.text) errors.push({ path: "announcement.text", message: "Write the announcement text before turning the strip on." });
    if (merged.linkUrl && !merged.linkLabel) errors.push({ path: "announcement.linkLabel", message: 'Add the link text (for example "Know more"), or remove the link address.' });
    if (merged.linkLabel && !merged.linkUrl) errors.push({ path: "announcement.linkUrl", message: "Add where the link should go, or remove the link text." });
    if (merged.showFrom && merged.showUntil && new Date(merged.showUntil).getTime() <= new Date(merged.showFrom).getTime()) {
      errors.push({ path: "announcement.showUntil", message: "The end must be after the start." });
    }
    if (errors.length) throw AppError.invalid(errors.length === 1 ? "Please fix 1 thing below." : `Please fix ${errors.length} things below.`, errors);
  }

  const changes = [...wanted].filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(val(rows, key)));
  if (changes.length) {
    await prisma.$transaction(async (tx) => {
      for (const [key, value] of changes) {
        await tx.siteSetting.upsert({ where: { key }, create: { key, value: value as never, updatedById: actor.id }, update: { value: value as never, updatedById: actor.id } });
        await audit(tx, { actor, action: "setting.update", entityType: "SiteSetting", entityId: key, before: { value: val(rows, key) }, after: { value } });
      }
    });
    await invalidate(NS);
  }
  return getHomepage();
}

// ---- public config ---------------------------------------------------------------------

export function getPublicSiteConfig() {
  return cached(NS, "config", 60, async () => {
    const [settings, disclaimers] = await Promise.all([getAllSettings(), getActiveDisclaimers()]);
    const v = (key: string) => settings.find((s) => s.key === key)!.value;
    return {
      site: { publicLaunched: v("site.publicLaunched") as boolean },
      brand: { name: v("brand.name") as string | null },
      contact: {
        phone: v("contact.phone") as string | null,
        whatsapp: v("contact.whatsapp") as string | null,
        email: v("contact.email") as string | null,
        officeAddress: v("contact.officeAddress") as string | null,
        callbackHours: v("contact.callbackHours") as string | null,
      },
      company: {
        legalName: v("company.legalName") as string | null,
        registrationDetails: v("company.registrationDetails") as string | null,
      },
      finder: {
        freeResultsPerGroup: v("finder.freeResultsPerGroup") as number,
        phoneOtp: (v(PHONE_OTP_SETTING) as boolean) && otpNotReadyReason() === null,
      },
      hero: { headline: v("hero.headline") as string | null, subtext: v("hero.subtext") as string | null },
      announcement: publicAnnouncement(stripFrom(settings), new Date()),
      disclaimers: Object.fromEntries(Object.values(disclaimers).map((d) => [d.key, { version: d.version, text: d.text }])),
    };
  });
}

/** `GET /site/config`: the cached settings bundle plus the featured cards, which are built fresh so a college or country
 *  that stops being live drops out at once (the response itself is cached for 60 s by HTTP). */
export async function getPublicSiteConfigWithFeatured() {
  const [base, rows] = await Promise.all([getPublicSiteConfig(), getAllSettings()]);
  return { ...base, featured: await publicFeatured(val<string[]>(rows, "home.featuredCountries"), val<string[]>(rows, "home.featuredColleges")) };
}
