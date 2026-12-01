import { prisma } from "../../lib/prisma";
import { publicWhere } from "../college/college.public.service";
import { countryStats } from "./country-content.service";
import { liveIndiaCounts } from "./state-counselling.service";

// Menus and sitemap (Phase 7d, history.md D-232 onwards). Only the data parts of the menus are served here (D-014): which countries,
// states, colleges, guides and pages exist and are live, with counts and alert flags. Labels and fixed links (Rank Predictor,
// Exams, ...) and the site's URL patterns stay in the frontend.

export const TOP_COLLEGES_PER_COUNTRY = 8;

export async function getExploreNavigation() {
  const [countries, states, stats, stateCounts, colleges, guides, pages] = await Promise.all([
    prisma.country.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { content: { select: { status: true } } } }),
    prisma.state.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { counselling: { select: { status: true } } } }),
    countryStats(),
    liveIndiaCounts(),
    prisma.college.findMany({
      where: { AND: [publicWhere, { kind: "ABROAD" }] },
      select: { slug: true, name: true, shortName: true, countryId: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.contentPage.findMany({ where: { kind: "GUIDE", status: "PUBLISHED" }, select: { slug: true, title: true }, orderBy: [{ sort: "asc" }, { publishedAt: "desc" }, { id: "asc" }] }),
    prisma.contentPage.findMany({ where: { kind: { not: "GUIDE" }, status: "PUBLISHED" }, select: { slug: true, kind: true, title: true }, orderBy: [{ kind: "asc" }, { sort: "asc" }, { title: "asc" }] }),
  ]);

  const byCountry = new Map<string, Array<{ slug: string; name: string; shortName: string | null }>>();
  for (const c of colleges) {
    const list = byCountry.get(c.countryId!) ?? [];
    if (list.length < TOP_COLLEGES_PER_COUNTRY) list.push({ slug: c.slug, name: c.name, shortName: c.shortName });
    byCountry.set(c.countryId!, list);
  }

  const live = countries.filter((c) => c.status === "LIVE");
  return {
    countries: live
      .map((c) => ({
        slug: c.slug, name: c.name, isoCode: c.isoCode,
        hasPage: c.content?.status === "PUBLISHED",
        liveCollegeCount: stats.count.get(c.id) ?? 0,
        nmcAlert: stats.alert.has(c.id),
        colleges: byCountry.get(c.id) ?? [],
      }))
      // A live country appears once it has something to open: its page or at least one live college.
      .filter((c) => c.hasPage || c.liveCollegeCount > 0),
    comingSoon: countries.filter((c) => c.status === "COMING_SOON").map((c) => ({ slug: c.slug, name: c.name, isoCode: c.isoCode })),
    states: states
      .map((s) => ({
        slug: s.slug, name: s.name, code: s.code,
        hasPage: s.isLive && s.counselling?.status === "PUBLISHED",
        liveCollegeCount: stateCounts.get(s.id) ?? 0,
      }))
      .filter((s) => s.hasPage || s.liveCollegeCount > 0),
    guides,
    pages,
  };
}

const at = (d: Date) => d.toISOString();
const newest = (...ds: Array<Date | null | undefined>) => new Date(Math.max(...ds.filter((d): d is Date => !!d).map((d) => d.getTime())));

/** Every public page's slug with when it last changed, grouped by type. The frontend turns them into URLs. */
export async function getSitemap() {
  const [colleges, countries, states, guides, pages, news] = await Promise.all([
    prisma.college.findMany({ where: publicWhere, select: { slug: true, updatedAt: true }, orderBy: { slug: "asc" } }),
    prisma.country.findMany({ where: { status: "LIVE", content: { is: { status: "PUBLISHED" } } }, select: { slug: true, updatedAt: true, content: { select: { updatedAt: true } } }, orderBy: { slug: "asc" } }),
    prisma.state.findMany({ where: { isLive: true, counselling: { is: { status: "PUBLISHED" } } }, select: { slug: true, updatedAt: true, counselling: { select: { updatedAt: true } } }, orderBy: { slug: "asc" } }),
    prisma.contentPage.findMany({ where: { kind: "GUIDE", status: "PUBLISHED" }, select: { slug: true, updatedAt: true }, orderBy: { slug: "asc" } }),
    prisma.contentPage.findMany({ where: { kind: { not: "GUIDE" }, status: "PUBLISHED" }, select: { slug: true, kind: true, updatedAt: true }, orderBy: { slug: "asc" } }),
    prisma.newsItem.findMany({ where: { status: "PUBLISHED", slug: { not: null } }, select: { slug: true, updatedAt: true }, orderBy: { slug: "asc" } }),
  ]);
  return {
    colleges: colleges.map((c) => ({ slug: c.slug, updatedAt: at(c.updatedAt) })),
    countries: countries.map((c) => ({ slug: c.slug, updatedAt: at(newest(c.updatedAt, c.content?.updatedAt)) })),
    states: states.map((s) => ({ slug: s.slug, updatedAt: at(newest(s.updatedAt, s.counselling?.updatedAt)) })),
    guides: guides.map((g) => ({ slug: g.slug, updatedAt: at(g.updatedAt) })),
    pages: pages.map((p) => ({ slug: p.slug, kind: p.kind, updatedAt: at(p.updatedAt) })),
    news: news.map((n) => ({ slug: n.slug!, updatedAt: at(n.updatedAt) })),
  };
}
