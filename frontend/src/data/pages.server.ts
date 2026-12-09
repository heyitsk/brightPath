/*
  Staff-written site pages (GET /pages/{slug}) and NEET guides (GET /guides, GET /guides/{slug}).
  The API answers 404 for an unknown or unpublished page; that becomes our normal "page not
  found". Addresses come from page-paths.ts. Server only: components import the types.
*/
import { data, type RouterContextProvider } from 'react-router'
import { apiFor, unwrap, type ServerApi } from '../api/client.server'
import type { paths } from '../api/schema'
import { canonicalUrl } from '../site'
import { exploreFor } from './navigation.server'
import { isSlug, pagePath, type FixedKind } from './page-paths'

export type SitePage = paths['/pages/{slug}']['get']['responses'][200]['content']['application/json']['page']
type GuideResponse = paths['/guides/{slug}']['get']['responses'][200]['content']['application/json']
export type Guide = GuideResponse['guide']
export type GuideCard = paths['/guides']['get']['responses'][200]['content']['application/json']['items'][number]
export type PageFaq = GuideResponse['faqs'][number]

/** What every content route renders: the page, its FAQs (guides only) and its canonical address. */
export type ContentPageData = { page: SitePage | Guide; faqs: PageFaq[]; canonical: string }

/** Our normal 404 for a page that does not exist or is not published. */
export const pageNotFound = () =>
  data({ code: 'PAGE_NOT_FOUND', message: 'This page does not exist or has not been published yet.' }, { status: 404 })

/** A published site page, or null when the API has none under this slug. */
export async function getPage(api: ServerApi, slug: string): Promise<SitePage | null> {
  if (!isSlug(slug)) return null
  const result = await api.GET('/pages/{slug}', { params: { path: { slug } } })
  if (result.response.status === 404) return null
  return unwrap(result).page
}

/** A published guide with its FAQs, or null when the API has none under this slug. */
export async function getGuide(api: ServerApi, slug: string): Promise<GuideResponse | null> {
  if (!isSlug(slug)) return null
  const result = await api.GET('/guides/{slug}', { params: { path: { slug } } })
  if (result.response.status === 404) return null
  return unwrap(result)
}

/** Published guides in the staff's order. */
export async function listGuides(api: ServerApi): Promise<GuideCard[]> {
  return unwrap(await api.GET('/guides')).items
}

/**
 * About, Contact and How we check live at fixed addresses whatever their slug: explore's
 * `pages[]` says which published page has the kind, and GET /pages/{slug} gives its text.
 * Throws our 404 when none is published.
 */
export async function loadFixedPage(
  request: Request,
  context: Readonly<RouterContextProvider>,
  kind: FixedKind,
): Promise<ContentPageData> {
  const explore = await exploreFor(request, context)
  // Without the list we cannot tell, so it is a server error, not "page not found".
  if (!explore) throw Response.json({ code: 'API_UNREACHABLE', message: 'The site API could not be reached.' }, { status: 503 })
  const slug = explore.pages.find((p) => p.kind === kind)?.slug
  const page = slug ? await getPage(apiFor(request), slug) : null
  if (!page || page.kind !== kind) throw pageNotFound()
  return { page, faqs: [], canonical: canonicalUrl(pagePath(kind, page.slug)) }
}
