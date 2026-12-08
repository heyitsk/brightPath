/*
  Where staff-written pages live on the site. The ONE place that turns a page's kind and slug
  into its public address: the admin list and preview link, the menus and footer, and the
  public routes all use it.

  ABOUT, CONTACT and HOW_WE_CHECK have fixed addresses whatever their slug (the slug is only
  their name in the system). A LEGAL page is at /{slug}; a guide at /neet/{slug}.
*/
import type { paths } from '../api/schema'

export type PageKind = paths['/pages/{slug}']['get']['responses'][200]['content']['application/json']['page']['kind']

/** The guides list. A guide's own page is under it. */
export const GUIDES_PATH = '/neet'

const FIXED_PATH = { ABOUT: '/about', CONTACT: '/contact', HOW_WE_CHECK: '/how-we-check' } as const
export type FixedKind = keyof typeof FIXED_PATH

export const isFixedKind = (kind: PageKind): kind is FixedKind => kind in FIXED_PATH

/** The public address of a page. */
export function pagePath(kind: PageKind, slug: string): string {
  if (isFixedKind(kind)) return FIXED_PATH[kind]
  if (kind === 'GUIDE') return `${GUIDES_PATH}/${slug}`
  return `/${slug}`
}

/** Lower-case words joined by single hyphens, the API's slug rule. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const isSlug = (slug: string) => SLUG_PATTERN.test(slug)

export const KIND_LABEL: Record<PageKind, string> = {
  ABOUT: 'About',
  CONTACT: 'Contact',
  LEGAL: 'Legal',
  HOW_WE_CHECK: 'How we check',
  GUIDE: 'Guide',
}
export const PAGE_KINDS = Object.keys(KIND_LABEL) as PageKind[]

/** Our own privacy page (src/content/privacy.md). A LEGAL page with this slug is never shown. */
export const PRIVACY_SLUG = 'privacy'

/**
 * First parts of every address the site's own routes use (src/routes.ts). A LEGAL page with one
 * of these slugs would be hidden behind that route, so the admin refuses it.
 */
const RESERVED_TOP_LEVEL = new Set([
  'about',
  'contact',
  'how-we-check',
  'neet',
  'news',
  'colleges',
  'college-finder',
  'compare',
  'mbbs-abroad',
  'neet-counselling',
  'neet-rank-predictor',
  'admin',
  'sitemap',
])

/**
 * Whether a LEGAL page's address is used by one of our own pages: 'privacy' (our privacy page is
 * shown instead), 'taken' (another of our routes has it) or null (free).
 */
export function legalSlugClash(slug: string): 'privacy' | 'taken' | null {
  if (slug === PRIVACY_SLUG) return 'privacy'
  return RESERVED_TOP_LEVEL.has(slug) ? 'taken' : null
}
