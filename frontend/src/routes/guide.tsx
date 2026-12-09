import { apiFor } from '../api/client.server'
import { ContentPage } from '../components/pages/ContentPage'
import { contentMeta } from '../components/pages/content-meta'
import { PageError } from '../components/shared/PageError'
import type { NavItem } from '../data/navigation'
import { getGuide, pageNotFound, type ContentPageData } from '../data/pages.server'
import { GUIDES_PATH, pagePath } from '../data/page-paths'
import { canonicalUrl } from '../site'
import type { Route } from './+types/guide'

/** A guide is shown, so the guides list has at least this one and is published. */
const GUIDES: NavItem = { label: 'NEET guides', href: GUIDES_PATH, published: true }

/** A published NEET guide with its FAQs (GET /guides/{slug} includes them). */
export async function loader({ request, params }: Route.LoaderArgs): Promise<ContentPageData> {
  const found = await getGuide(apiFor(request), params.slug)
  if (!found) throw pageNotFound()
  return { page: found.guide, faqs: found.faqs, canonical: canonicalUrl(pagePath('GUIDE', found.guide.slug)) }
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data }) => contentMeta(data)

export default function GuidePage({ loaderData }: Route.ComponentProps) {
  return <ContentPage data={loaderData} parents={[GUIDES]} />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Guide not found" />
}
