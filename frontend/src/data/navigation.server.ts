import type { ServerApi } from '../api/client.server'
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
export async function getNavigation(api: ServerApi): Promise<Navigation> {
  const [explore, india] = await Promise.all([loadExplore(api), loadIndiaColleges(api)])
  return publishedOnly(buildNavigation(explore, india))
}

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
