import type { SiteConfig } from './root'

/*
  The public site switch (GET /site/config → site.publicLaunched). While it is false, every public
  page shows "coming soon" (the gate is the middleware in root.tsx), except the pages listed here.
*/

/** The ONE list of public pages open before launch. The coming soon page shows each note and link. */
/** `asLink`: a small text link instead of a button (vermilion is only for the one primary action). */
export const OPEN_BEFORE_LAUNCH: { path: string; label: string; note: string; asLink?: boolean }[] = [
  {
    path: '/neet-rank-predictor',
    label: 'NEET Rank Predictor',
    note: 'Meanwhile, check your likely NEET rank with our free predictor.',
  },
  {
    // Open because the predictor's call-back form links to it.
    path: '/privacy',
    label: 'Privacy policy',
    note: 'How we handle your details:',
    asLink: true,
  },
]

/** Routes match whatever the letter case and trailing slash, so the checks below ignore both. */
const normalise = (pathname: string) => pathname.toLowerCase().replace(/\/+$/, '') || '/'

/** The staff area: never gated, and never needs the site API. */
export function isAdminPath(pathname: string) {
  const path = normalise(pathname)
  return path === '/admin' || path.startsWith('/admin/')
}

/**
 * sitemap.xml and robots.txt: never gated (the coming soon page is HTML, and robots.txt must say
 * "Disallow: /" before launch). They read site.publicLaunched themselves. Exact paths, as routed.
 */
const CRAWLER_FILES = new Set(['/sitemap.xml', '/robots.txt'])
export const isCrawlerFile = (pathname: string) => CRAWLER_FILES.has(pathname)

export function isOpenBeforeLaunch(pathname: string) {
  const path = normalise(pathname)
  return OPEN_BEFORE_LAUNCH.some((page) => page.path === path)
}

/** Error code the gate throws; the root ErrorBoundary and meta turn it into the coming soon page. */
export const COMING_SOON = 'COMING_SOON'

/** What the gate sends with it: the page has no root loader data, and its header and footer need the config. */
export type ComingSoonData = {
  code: typeof COMING_SOON
  siteConfig: SiteConfig
  year: number
}
