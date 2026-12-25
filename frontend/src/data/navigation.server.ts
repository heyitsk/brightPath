import { createContext, type RouterContextProvider } from 'react-router'
import { apiFor, type ServerApi } from '../api/client.server'
import { COLLEGE_TYPES } from '../components/college/college-data'
import { listColleges, type CollegeCard, type CollegeList, type CollegeListQuery } from './colleges'
import {
  buildNavigation,
  collegeLink,
  publishedOnly,
  type CountItem,
  type ExploreIndia,
  type ExploreResponse,
  type Navigation,
} from './navigation'

/**
 * Menu, footer and tab bar data. Countries and the state pages come from
 * GET /navigation/explore; "Study in India" from loadIndia(). `featured` is the site config's
 * featured colleges. The result goes through publishedOnly(), so only links to live pages reach
 * the menus, footer and tab bar.
 *
 * Never throws: if a call fails, its part is left out (no countries or place-page links, or a
 * block of "Study in India") and the rest of the site keeps working.
 */
export async function getNavigation(api: ServerApi, explore: ExploreLoader, featured: CollegeCard[]): Promise<Navigation> {
  const [data, india] = await Promise.all([explore(), loadIndia(api, featured)])
  return publishedOnly(buildNavigation(data, india))
}

/** GET /navigation/explore for this request, fetched at most once; null when it failed. */
export type ExploreLoader = () => Promise<ExploreResponse | null>

/**
 * This request's explore loader. The root middleware sets it; the root loader (menus) and page
 * loaders that need to know which pages exist (About, Contact, How we check) share its one call.
 */
export const exploreContext = createContext<ExploreLoader | null>(null)

export function lazyExplore(api: ServerApi): ExploreLoader {
  let call: Promise<ExploreResponse | null> | undefined
  return () => (call ??= loadExplore(api))
}

/** This request's shared explore loader (a fresh one if the middleware did not set it). */
export function exploreLoaderFor(request: Request, context: Readonly<RouterContextProvider>): ExploreLoader {
  return context.get(exploreContext) ?? lazyExplore(apiFor(request))
}

/** The explore data for a page loader, from the request's one shared call. */
export const exploreFor = (request: Request, context: Readonly<RouterContextProvider>) => exploreLoaderFor(request, context)()

async function loadExplore(api: ServerApi): Promise<ExploreResponse | null> {
  try {
    const result = await api.GET('/navigation/explore')
    return result.data ?? null
  } catch {
    return null
  }
}

const MENU_STATES = 6
const MENU_POPULAR = 6
const MENU_TTL_MS = 60_000

/** One entry per distinct query below (six at most), shared by all visitors: the menu is the same for everyone. */
const menuLists = new Map<string, { expires: number; call: Promise<CollegeList | null> }>()

/** listColleges() for the menu, asked at most once a minute. null when it failed; a failure is not kept. */
function menuList(api: ServerApi, query: CollegeListQuery): Promise<CollegeList | null> {
  const key = JSON.stringify(query)
  const hit = menuLists.get(key)
  if (hit && hit.expires > Date.now()) return hit.call
  const call: Promise<CollegeList | null> = listColleges(api, query).catch(() => {
    // A slow failure must not drop the newer call that has replaced it.
    if (menuLists.get(key)?.call === call) menuLists.delete(key)
    return null
  })
  menuLists.set(key, { expires: Date.now() + MENU_TTL_MS, call })
  return call
}

/** "Study in India": counts by type and state, and the homepage's featured colleges (else the first ready ones). */
async function loadIndia(api: ServerApi, featured: CollegeCard[]): Promise<ExploreIndia | null> {
  const picked = featured.filter((c) => c.kind === 'INDIA')
  const [all, ...types] = await Promise.all([
    menuList(api, { kind: 'INDIA', pageSize: picked.length ? 1 : MENU_POPULAR }),
    // facets.ownership also counts foreign colleges, so each type's count is asked for on its own.
    ...Object.entries(COLLEGE_TYPES).map(async ([type, { label, ownership }]): Promise<CountItem | null> => {
      const list = await menuList(api, { kind: 'INDIA', ownership, pageSize: 1 })
      return list && { label, href: `/colleges?type=${type}`, published: true, count: Number(list.total) }
    }),
  ])
  if (all && Number(all.total) === 0) return null
  return {
    total: all && Number(all.total),
    // With a count missing, the whole block is left out: a list without that type would look complete.
    types: types.every((t) => t !== null) ? types.filter((t) => t.count > 0) : [],
    states: (all?.facets.states ?? [])
      .map((s): CountItem => ({ label: s.name, href: `/colleges?state=${s.slug}`, published: true, count: Number(s.count) }))
      .filter((s) => s.count > 0)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'en'))
      .slice(0, MENU_STATES),
    popular: (picked.length ? picked : (all?.items ?? []))
      .slice(0, MENU_POPULAR)
      .map((c) => collegeLink(c, c.shortName || c.name)),
  }
}
