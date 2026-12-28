import { data } from 'react-router'
import { apiFor } from '../api/client.server'
import { AbroadCollege } from '../components/college/AbroadCollege'
import { IndiaCollege } from '../components/college/IndiaCollege'
import { PageError } from '../components/shared/PageError'
import { formatLakh } from '../components/shared/format'
import { isAbroad, isIndia } from '../components/college/college-data'
import { asCategory, asQuota, asRound } from '../components/college/closing-rank-labels'
import { getClosingRanks, getCollege, type ClosingRanksQuery } from '../data/colleges'
import collegeStyles from '../styles/pages/college.css?url'
import type { Route } from './+types/college'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: collegeStyles }]

const notFound = () => data({ code: 'COLLEGE_NOT_FOUND', message: 'We could not find that college.' }, { status: 404 })

/**
 * Filters for the closing-rank table, from the address bar. Unknown values are dropped, so a bad
 * link shows the unfiltered table instead of an error. The year defaults to the newest one.
 */
function rankFilters(url: URL, latestYear: number): ClosingRanksQuery {
  const sp = url.searchParams
  const year = Number(sp.get('year'))
  const pwd = sp.get('pwd')
  return {
    year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : latestYear,
    quota: asQuota(sp.get('quota')),
    category: asCategory(sp.get('category')),
    round: asRound(sp.get('round')),
    pwd: pwd === 'true' ? true : pwd === 'false' ? false : undefined,
  }
}

/**
 * GET /colleges/{slug}; for an Indian college with closing ranks, also GET /colleges/{slug}/closing-ranks
 * with the table's filters. Unknown or unlisted colleges are a 404.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const api = apiFor(request)
  const college = await getCollege(api, params.slug)
  if (!college || !(isAbroad(college) || isIndia(college))) throw notFound()
  const summary = isIndia(college) ? college.closingRanksSummary : null
  const filters = summary ? rankFilters(new URL(request.url), Number(summary.latestYear)) : null
  const ranks = filters ? await getClosingRanks(api, college.slug, filters) : null
  return { college, ranks, filters }
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data }) => {
  const college = data?.college
  if (!college) return [{ title: 'College not found' }]
  if (isAbroad(college)) {
    const country = college.country?.name ?? ''
    const total =
      college.totalCourseFeeInr != null ? `, ${formatLakh(Number(college.totalCourseFeeInr))} total for the whole course` : ''
    return [
      { title: `${college.name}, ${country}: MBBS fees and recognition` },
      {
        name: 'description',
        content: `${college.name} in ${college.city}, ${country}. WDOMS listing, NMC 2021 rules check, NMC alerts and the whole-course fee${total}. Each fact shows the date it was checked.`,
      },
    ]
  }
  const seats = college.india?.mbbsSeats != null ? `${Number(college.india.mbbsSeats)} MBBS seats, ` : ''
  return [
    { title: `${college.name}, ${college.city}: MBBS seats and fees` },
    {
      name: 'description',
      content: `${college.name} in ${college.city}, ${college.state?.name ?? ''}. ${seats}fees, hospital and how to get a seat. Each fact shows the date it was checked.`,
    },
    // A college whose details are still being checked has a page, but search engines should not list it yet.
    ...(college.indexable ? [] : [{ name: 'robots', content: 'noindex,follow' }]),
  ]
}

export default function College({ loaderData }: Route.ComponentProps) {
  const { college, ranks, filters } = loaderData
  if (isAbroad(college)) return <AbroadCollege college={college} />
  if (isIndia(college)) return <IndiaCollege college={college} ranks={ranks} filters={filters} />
  return null
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="College not found" />
}
