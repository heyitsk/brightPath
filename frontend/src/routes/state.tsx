import { data } from 'react-router'
import { apiFor } from '../api/client.server'
import { PageError } from '../components/shared/PageError'
import { StatePage } from '../components/state/StatePage'
import { listColleges } from '../data/colleges'
import { getStatePage, type StatePageData } from '../data/places.server'
import { canonicalUrl } from '../site'
import stateStyles from '../styles/pages/state.css?url'
import type { Route } from './+types/state'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: stateStyles }]

const notFound = () =>
  data({ code: 'STATE_NOT_FOUND', message: 'We do not have a counselling page for that state yet.' }, { status: 404 })

/**
 * GET /counselling/states/{slug} plus the colleges in its counselling (GET /colleges?kind=INDIA&state=…).
 * A state that is unknown, not live or whose page is not published answers 404, our normal 404.
 */
export async function loader({ request, params }: Route.LoaderArgs): Promise<StatePageData> {
  const api = apiFor(request)
  const slug = params.state
  const [page, list] = await Promise.all([getStatePage(api, slug), listColleges(api, { kind: 'INDIA', state: slug })])
  if (!page) throw notFound()
  return {
    ...page,
    colleges: list.items,
    collegesTotal: Number(list.total),
    canonical: canonicalUrl(`/neet-counselling/${page.state.slug}`),
  }
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data: page }) => {
  if (!page) return [{ title: 'State not found' }]
  const { state, counselling, collegesTotal } = page
  const fees = collegesTotal > 0 ? `, and seats and fees for ${collegesTotal} ${collegesTotal === 1 ? 'college' : 'colleges'}` : ''
  return [
    { title: counselling.seoTitle ?? `NEET UG counselling in ${state.name}: steps, rules and colleges` },
    {
      name: 'description',
      content:
        counselling.seoDescription ??
        `How state quota MBBS seats are filled in ${state.name}: who runs counselling, who can apply, the steps${fees}.`,
    },
    { tagName: 'link', rel: 'canonical', href: page.canonical },
  ]
}

export default function StateCounselling({ loaderData }: Route.ComponentProps) {
  return <StatePage page={loaderData} />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="State not found" />
}
