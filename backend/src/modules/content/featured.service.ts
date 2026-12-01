import type { FieldError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { cardInclude, cards, publicWhere } from "../college/college.public.service";

// Featured countries and colleges on the homepage (D-192, Phase 7a). Chosen by an admin as ordered slug lists (settings
// home.featuredCountries / home.featuredColleges). A country must be LIVE and a college publicly visible; the admin view flags
// an item that has stopped qualifying (`stale`), and the public read simply leaves it out.

export const MAX_FEATURED = 8;

async function liveCountryCounts(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await prisma.college.groupBy({ by: ["countryId"], where: { AND: [publicWhere, { countryId: { in: ids } }] }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.countryId!, r._count._all]));
}

/** Admin view: every listed slug, in order, with whether it still qualifies. */
export async function featuredAdminView(countrySlugs: string[], collegeSlugs: string[]) {
  const [countries, colleges, visible] = await Promise.all([
    prisma.country.findMany({ where: { slug: { in: countrySlugs } }, select: { slug: true, name: true, status: true } }),
    prisma.college.findMany({ where: { slug: { in: collegeSlugs } }, select: { slug: true, name: true } }),
    prisma.college.findMany({ where: { AND: [publicWhere, { slug: { in: collegeSlugs } }] }, select: { slug: true } }),
  ]);
  const cBy = new Map(countries.map((c) => [c.slug, c]));
  const kBy = new Map(colleges.map((c) => [c.slug, c]));
  const live = new Set(visible.map((v) => v.slug));
  return {
    featuredCountries: countrySlugs.map((slug) => ({ slug, name: cBy.get(slug)?.name ?? null, stale: cBy.get(slug)?.status !== "LIVE" })),
    featuredColleges: collegeSlugs.map((slug) => ({ slug, name: kBy.get(slug)?.name ?? null, stale: !live.has(slug) })),
  };
}

/** Field problems for a new list. Each slug must exist and qualify now; no duplicates; at most 8. */
export async function featuredProblems(kind: "featuredCountries" | "featuredColleges", slugs: string[]): Promise<FieldError[]> {
  const out: FieldError[] = [];
  if (slugs.length > MAX_FEATURED) out.push({ path: kind, message: `Feature at most ${MAX_FEATURED}.` });
  const seen = new Set<string>();
  slugs.forEach((s, i) => {
    if (seen.has(s)) out.push({ path: `${kind}[${i}]`, message: `"${s}" is listed twice.` });
    seen.add(s);
  });
  if (kind === "featuredCountries") {
    const rows = await prisma.country.findMany({ where: { slug: { in: slugs } }, select: { slug: true, name: true, status: true } });
    const by = new Map(rows.map((r) => [r.slug, r]));
    slugs.forEach((s, i) => {
      const c = by.get(s);
      if (!c) out.push({ path: `${kind}[${i}]`, message: `There is no country "${s}".` });
      else if (c.status !== "LIVE") out.push({ path: `${kind}[${i}]`, message: `${c.name} is not live yet, so it cannot be featured.` });
    });
  } else {
    const [all, visible] = await Promise.all([
      prisma.college.findMany({ where: { slug: { in: slugs } }, select: { slug: true, name: true } }),
      prisma.college.findMany({ where: { AND: [publicWhere, { slug: { in: slugs } }] }, select: { slug: true } }),
    ]);
    const by = new Map(all.map((r) => [r.slug, r]));
    const live = new Set(visible.map((v) => v.slug));
    slugs.forEach((s, i) => {
      const c = by.get(s);
      if (!c) out.push({ path: `${kind}[${i}]`, message: `There is no college "${s}".` });
      else if (!live.has(s)) out.push({ path: `${kind}[${i}]`, message: `${c.name} is not live on the site, so it cannot be featured.` });
    });
  }
  return out;
}

/** Public cards, in the admin's order, leaving out anything that no longer qualifies. */
export async function publicFeatured(countrySlugs: string[], collegeSlugs: string[]) {
  const [countries, collegeRows] = await Promise.all([
    countrySlugs.length ? prisma.country.findMany({ where: { slug: { in: countrySlugs }, status: "LIVE" }, select: { id: true, slug: true, name: true, isoCode: true } }) : [],
    collegeSlugs.length ? prisma.college.findMany({ where: { AND: [publicWhere, { slug: { in: collegeSlugs } }] }, include: cardInclude }) : [],
  ]);
  const counts = await liveCountryCounts(countries.map((c) => c.id));
  const cBy = new Map(countries.map((c) => [c.slug, c]));
  const collegeCards = await cards(collegeRows);
  const kBy = new Map(collegeCards.map((c) => [c.slug, c]));
  return {
    countries: countrySlugs.flatMap((s) => {
      const c = cBy.get(s);
      return c ? [{ slug: c.slug, name: c.name, isoCode: c.isoCode, liveCollegeCount: counts.get(c.id) ?? 0 }] : [];
    }),
    colleges: collegeSlugs.flatMap((s) => (kBy.has(s) ? [kBy.get(s)!] : [])),
  };
}
