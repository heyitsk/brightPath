/*
  sitemap.xml and robots.txt (handoff section 6). Addresses use the site's own helpers, so they
  stay the same as the links on the pages: countryHref/stateHref (navigation.ts), pagePath
  (page-paths.ts) and canonicalUrl (site.ts) for the one public origin.
*/
import type { paths } from '../api/schema'
import { canonicalUrl } from '../site'
import { countryHref, stateHref } from './navigation'
import { GUIDES_PATH, legalSlugClash, pagePath } from './page-paths'

export type SitemapData = paths['/sitemap']['get']['responses'][200]['content']['application/json']

type Entry = { path: string; updatedAt?: string }

/** Fixed public pages. /neet (the guides list) is added only when a guide is published: without one it is a 404. */
const FIXED_PATHS = ['/', '/neet-rank-predictor', '/college-finder', '/compare', '/colleges', '/news', '/privacy']

const escapeXml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string)

/** Every public address once, newest change kept, in a stable order. */
function entries(data: SitemapData): Entry[] {
  const list: Entry[] = [
    ...FIXED_PATHS.map((path) => ({ path })),
    ...(data.guides.length ? [{ path: GUIDES_PATH }] : []),
    ...data.colleges.map((c) => ({ path: `/colleges/${c.slug}`, updatedAt: c.updatedAt })),
    ...data.countries.map((c) => ({ path: countryHref(c.slug), updatedAt: c.updatedAt })),
    ...data.states.map((s) => ({ path: stateHref(s.slug), updatedAt: s.updatedAt })),
    ...data.guides.map((g) => ({ path: pagePath('GUIDE', g.slug), updatedAt: g.updatedAt })),
    // A legal page whose slug one of our own routes uses is never shown, so it is not listed.
    ...data.pages
      .filter((p) => p.kind !== 'LEGAL' || legalSlugClash(p.slug) === null)
      .map((p) => ({ path: pagePath(p.kind, p.slug), updatedAt: p.updatedAt })),
    ...data.news.map((n) => ({ path: `/news/${n.slug}`, updatedAt: n.updatedAt })),
  ]
  const byPath = new Map<string, Entry>()
  for (const e of list) {
    const seen = byPath.get(e.path)
    if (!seen || (e.updatedAt && (!seen.updatedAt || e.updatedAt > seen.updatedAt))) byPath.set(e.path, e)
  }
  return [...byPath.values()]
}

/** A date such as 2026-12-09 (W3C date, what lastmod expects), or null when the API sent no usable time. */
function lastmod(updatedAt: string | undefined): string | null {
  if (!updatedAt) return null
  const time = new Date(updatedAt)
  return Number.isNaN(time.getTime()) ? null : time.toISOString().slice(0, 10)
}

const urlset = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}</urlset>\n`

/** An empty sitemap, for before the public launch. */
export const emptySitemap = () => urlset('')

export function sitemapXml(data: SitemapData): string {
  const body = entries(data)
    .map((e) => {
      const date = lastmod(e.updatedAt)
      return `  <url><loc>${escapeXml(canonicalUrl(e.path))}</loc>${date ? `<lastmod>${date}</lastmod>` : ''}</url>\n`
    })
    .join('')
  return urlset(body)
}

/** Before launch: keep every crawler out. After: everything but the staff area, plus the sitemap. */
export function robotsTxt(launched: boolean): string {
  if (!launched) return 'User-agent: *\nDisallow: /\n'
  return `User-agent: *\nDisallow: /admin\n\nSitemap: ${canonicalUrl('/sitemap.xml')}\n`
}
