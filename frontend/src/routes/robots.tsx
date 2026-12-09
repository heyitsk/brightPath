import { siteConfigContext } from '../api/site-config.server'
import { robotsTxt } from '../data/sitemap.server'
import type { Route } from './+types/robots'

/**
 * /robots.txt (handoff section 6). Before the public launch it keeps every crawler out; after it,
 * only the staff area is closed and the sitemap is named. Without /site/config we cannot tell
 * which, so it is a 503: search engines then crawl nothing for now and ask again later.
 */
export function loader({ context }: Route.LoaderArgs) {
  const config = context.get(siteConfigContext)?.data
  if (!config) {
    return new Response('robots.txt is not available right now.\n', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600' },
    })
  }
  return new Response(robotsTxt(config.site.publicLaunched), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })
}
