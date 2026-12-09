import { apiFor } from '../api/client.server'
import { safeCall } from '../api/errors'
import { siteConfigContext } from '../api/site-config.server'
import { emptySitemap, sitemapXml } from '../data/sitemap.server'
import type { Route } from './+types/sitemap'

/**
 * /sitemap.xml from GET /sitemap (handoff section 6). Before the public launch it is an empty
 * urlset. When the API cannot answer it is a 503, never an empty sitemap, so search engines
 * retry instead of dropping every page. Before launch the root middleware makes it no-store.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const config = context.get(siteConfigContext)?.data
  if (!config) return unavailable()
  if (!config.site.publicLaunched) return xml(emptySitemap())

  const result = await safeCall(apiFor(request).GET('/sitemap'))
  if (!('data' in result) || !result.data) return unavailable()
  return xml(sitemapXml(result.data))
}

const xml = (body: string) =>
  new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })

const unavailable = () =>
  new Response('The sitemap is not available right now. Please try again later.\n', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600' },
  })
