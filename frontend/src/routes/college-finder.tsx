import { useNavigation } from 'react-router'
import { apiFor, unwrap } from '../api/client.server'
import { safeCall } from '../api/errors'
import type { components } from '../api/schema'
import { siteConfigContext } from '../api/site-config.server'
import { PickBar } from '../components/compare/picks'
import { usePicks } from '../components/compare/use-picks'
import { checkQuery, enquiryContext, PATH, readQuery, toBody, type FieldErrors, type FinderResponse } from '../components/finder/finder'
import { FinderForm } from '../components/finder/FinderForm'
import { FinderResults } from '../components/finder/FinderResults'
import { Crumbs } from '../components/shared/Crumbs'
import { HOME } from '../components/shared/home'
import { PageError } from '../components/shared/PageError'
import { TalkToCounsellor } from '../components/site/TalkToCounsellor'
import { canonicalUrl } from '../site'
import finderStyles from '../styles/pages/finder.css?url'
import type { Route } from './+types/college-finder'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: finderStyles }]

export const meta: Route.MetaFunction = ({ data: page }) => {
  const title = 'College Finder: MBBS colleges in India for your NEET score or rank'
  return [
    { title: page?.brand ? `${title} | ${page.brand}` : title },
    {
      name: 'description',
      content:
        'Enter your NEET score or All-India Rank, category and home state to see MBBS colleges in India where students with a similar rank got a seat, with past closing ranks and total fees.',
    },
    { tagName: 'link', rel: 'canonical', href: canonicalUrl(PATH) },
    ...(page?.searched ? [{ name: 'robots', content: 'noindex,follow' }] : []),
  ]
}

/** Plain words for a search that failed. The student's own mistakes are caught by checkQuery() before this. */
function problemText(status: number, error: unknown): string {
  const body = (error as Partial<components['schemas']['ErrorEnvelope']> | undefined)?.error
  if (status === 404) return 'NEET rank data has not been published yet. If you know your All-India Rank, search with that instead.'
  if (status === 422) return body?.fields?.map((f) => f.message).join(' ') || 'Please check your details and search again.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status === 0) return 'Could not reach the server. Check your connection and try again.'
  return 'The server had a problem finding colleges. Please try again in a moment.'
}

export async function loader({ request, url, context }: Route.LoaderArgs) {
  const api = apiFor(request)
  const query = readQuery(url.searchParams)
  // A link from the Rank Predictor has the score but no home state: the form is filled in, not searched.
  const searched = url.searchParams.has('state')
  const errors: FieldErrors = searched ? checkQuery(query) : {}
  const ready = searched && Object.keys(errors).length === 0

  // Always without an unlock token: this answer is the same for every visitor.
  const [states, search] = await Promise.all([
    api.GET('/counselling/states').then(unwrap),
    ready ? safeCall(api.POST('/finder/search', { body: toBody(query) })) : null,
  ])
  const result = search && 'data' in search ? ((search.data as FinderResponse | undefined) ?? null) : null
  return {
    query,
    searched,
    errors,
    states: states.items.map((s) => ({ slug: s.slug, name: s.name })).sort((a, b) => a.name.localeCompare(b.name, 'en')),
    result,
    problem: search && !result ? problemText(search.response.status, search.error) : null,
    brand: context.get(siteConfigContext)?.data?.brand.name ?? null,
  }
}

export default function CollegeFinder({ loaderData }: Route.ComponentProps) {
  const { query, states, errors, result, problem } = loaderData
  const navigation = useNavigation()
  const picks = usePicks()
  const busy = navigation.state === 'loading' && navigation.location.pathname === PATH
  // A new search starts the form and the results afresh; back and forward fill the form in again.
  const key = JSON.stringify(query)

  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME]} current="College Finder" />
        <header className="page-head" style={{ paddingBottom: 20 }}>
          <h1>College Finder</h1>
          <p className="lead">
            MBBS colleges in India where students with a rank like yours got a seat, by category, home state and budget. Each
            one shows the closing rank we compared.
          </p>
        </header>
      </div>

      <div className="wrap finder">
        <FinderForm key={key} query={query} states={states} errors={errors} busy={busy} />
        <div className="finder-results" aria-busy={busy || undefined}>
          {busy && (
            <p className="res-status" role="status">
              Finding colleges…
            </p>
          )}
          {result ? (
            <FinderResults key={key} query={query} data={result} picks={picks} />
          ) : problem ? (
            <div className="callout" role="alert" style={{ margin: 0 }}>
              <h3>We could not search</h3>
              <p>{problem}</p>
            </div>
          ) : (
            <div className="callout" style={{ margin: 0 }}>
              <h3>Your colleges will appear here</h3>
              <p>Enter your NEET score or All-India Rank, category and home state, then press Find colleges.</p>
            </div>
          )}
          <PickBar picks={picks} category={query.category} />
        </div>
      </div>
      {/* With locked results the unlock form is on the page instead (the two share their field ids). */}
      {result && Number(result.india.locked) === 0 && (
        <TalkToCounsellor key={key} source="FINDER" context={enquiryContext(query, result.india.items)} />
      )}
    </>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
