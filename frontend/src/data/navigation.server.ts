import { createContext, type RouterContextProvider } from 'react-router'
import { apiFor, type ServerApi } from '../api/client.server'
import { listColleges } from './colleges'
import { buildNavigation, collegeLink, publishedOnly, type ExploreResponse, type Navigation, type NavItem } from './navigation'

/**
 * Menu, footer and tab bar data. Countries, states and their colleges come from
 * GET /navigation/explore; "Study in India" lists up to 20 ready Indian colleges from
 * GET /colleges/?kind=INDIA (explore has no Indian college list). The result goes through
 * publishedOnly(), so only links to live pages reach the menus, footer and tab bar.
 *
 * Never throws: if a call fails, its part is left out (no countries, states or place-page links,
 * or no Indian colleges) and the rest of the site keeps working.
 */
export async function getNavigation(api: ServerApi, explore: ExploreLoader): Promise<Navigation> {
  const [data, india] = await Promise.all([explore(), loadIndiaColleges(api)])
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

async function loadIndiaColleges(api: ServerApi): Promise<NavItem[]> {
  try {
    const india = await listColleges(api, { kind: 'INDIA', pageSize: 20 })
    return india.items.map((card) => collegeLink(card, card.shortName ?? card.name))
  } catch {
    return []
  }
}
