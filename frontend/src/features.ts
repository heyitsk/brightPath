/*
  Launch switches for public features that are hidden until they are ready. Each one is the
  single place to flip to bring its feature back; everything that depends on it reads it here.
  No imports, so routes, data files and components can all use this file.
*/

/**
 * Country pages (/mbbs-abroad/:country) and state counselling pages (/neet-counselling/:state).
 * Off: both answer the normal 404 page (middleware in root.tsx), no menu, list or breadcrumb
 * links to them (isLive() in data/navigation.ts), and the footer blurb speaks of India only.
 */
export const PLACE_PAGES_LIVE = false

/** The "Request a call back" form in TalkToCounsellor. Turn on once POST /enquiries is connected. */
export const CALLBACK_FORM_LIVE = false

/** "Add to compare" and "Compare with similar colleges" on college pages. Turn on when /compare exists. */
export const COMPARE_LIVE = false

/** True for a country or state page address while PLACE_PAGES_LIVE is off (any letter case). */
export function isHiddenPlacePage(pathname: string): boolean {
  if (PLACE_PAGES_LIVE) return false
  const path = pathname.toLowerCase()
  return path.startsWith('/mbbs-abroad/') || path.startsWith('/neet-counselling/')
}
