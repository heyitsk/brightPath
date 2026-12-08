import { apiFor } from '../api/client.server'
import { ContentPage } from '../components/pages/ContentPage'
import { contentMeta } from '../components/pages/content-meta'
import { PageError } from '../components/shared/PageError'
import { getPage, pageNotFound, type ContentPageData } from '../data/pages.server'
import { pagePath } from '../data/page-paths'
import { canonicalUrl } from '../site'
import type { Route } from './+types/legal-page'

/**
 * A published legal page (terms, grievance officer, disclaimer…) at /{slug}. This is the last
 * public route: every fixed address ranks above it, so /privacy stays our own page. A page of
 * another kind under this slug is not shown here (it has its own address).
 */
export async function loader({ request, params }: Route.LoaderArgs): Promise<ContentPageData> {
  const page = await getPage(apiFor(request), params.slug)
  if (!page || page.kind !== 'LEGAL') throw pageNotFound()
  return { page, faqs: [], canonical: canonicalUrl(pagePath('LEGAL', page.slug)) }
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data }) => contentMeta(data)

export default function LegalPage({ loaderData }: Route.ComponentProps) {
  return <ContentPage data={loaderData} />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
