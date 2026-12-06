import { data } from 'react-router'
import { apiFor } from '../api/client.server'
import { CountryPage } from '../components/country/CountryPage'
import { PageError } from '../components/shared/PageError'
import { listColleges } from '../data/colleges'
import { getCountryPage, type CountryPageData } from '../data/places.server'
import { canonicalUrl } from '../site'
import countryStyles from '../styles/pages/country.css?url'
import type { Route } from './+types/country'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: countryStyles }]

const notFound = () => data({ code: 'COUNTRY_NOT_FOUND', message: 'We do not have a page for that country yet.' }, { status: 404 })

/**
 * GET /countries/{slug} plus its listed colleges (GET /colleges?kind=ABROAD&country=…). A country
 * that is unknown, not live or whose page is not published answers 404, which is our normal 404.
 */
export async function loader({ request, params }: Route.LoaderArgs): Promise<CountryPageData> {
  const api = apiFor(request)
  const slug = params.country
  const [page, list] = await Promise.all([getCountryPage(api, slug), listColleges(api, { kind: 'ABROAD', country: slug })])
  if (!page) throw notFound()
  return {
    ...page,
    colleges: list.items,
    collegesTotal: Number(list.total),
    canonical: canonicalUrl(`/mbbs-abroad/${page.country.slug}`),
  }
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data: page }) => {
  if (!page) return [{ title: 'Country not found' }]
  const { country, content, collegesTotal } = page
  const colleges = collegesTotal > 0 ? `, and the ${collegesTotal} ${collegesTotal === 1 ? 'college' : 'colleges'} we have checked` : ''
  return [
    { title: content.seoTitle ?? `MBBS in ${country.name}: fees, NMC rules and colleges we have checked` },
    {
      name: 'description',
      content: content.seoDescription ?? `MBBS in ${country.name}: costs, the NMC 2021 rules${colleges}. Every fact shows its source and the date it was checked.`,
    },
    { tagName: 'link', rel: 'canonical', href: page.canonical },
  ]
}

export default function Country({ loaderData }: Route.ComponentProps) {
  return <CountryPage page={loaderData} />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Country not found" />
}
