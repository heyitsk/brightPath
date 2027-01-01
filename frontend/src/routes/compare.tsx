import { Form, Link, useNavigate, useNavigation } from 'react-router'
import { apiFor } from '../api/client.server'
import { safeCall } from '../api/errors'
import { siteConfigContext } from '../api/site-config.server'
import { AddCollege, type Found } from '../components/compare/AddCollege'
import { compareHref, MAX_COLLEGES, PATH, placeOf, readQuery, type CompareResponse } from '../components/compare/compare'
import { CompareTable } from '../components/compare/CompareTable'
import { CATEGORIES, type Category } from '../components/rank/labels'
import { Crumbs } from '../components/shared/Crumbs'
import { Estimate } from '../components/shared/Estimate'
import { HOME } from '../components/shared/home'
import { PageError } from '../components/shared/PageError'
import { SourcesList } from '../components/shared/SourcesList'
import { TalkToCounsellor } from '../components/site/TalkToCounsellor'
import { getCollege, listColleges } from '../data/colleges'
import { canonicalUrl } from '../site'
import compareStyles from '../styles/pages/compare.css?url'
import type { Route } from './+types/compare'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: compareStyles }]

/** Search results shown at once; the ones already chosen are taken out of them. */
const RESULTS = 8

export const meta: Route.MetaFunction = ({ data: page }) => {
  const names = page?.result?.colleges.map((c) => c.shortName ?? c.name)
  const title = names ? `${names.join(' vs ')}: MBBS colleges compared` : 'Compare MBBS colleges side by side'
  return [
    { title: page?.brand ? `${title} | ${page.brand}` : title },
    {
      name: 'description',
      content: 'Put two or three MBBS colleges side by side, in India or abroad: total fees, seats, recognition and past closing ranks, and see what is different.',
    },
    { tagName: 'link', rel: 'canonical', href: canonicalUrl(PATH) },
    // Every pair of colleges is an address of its own; only the plain page is for search engines.
    ...(page?.searched ? [{ name: 'robots', content: 'noindex,follow' }] : []),
  ]
}

function problemText(status: number): string {
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status === 0) return 'Could not reach the server. Check your connection and try again.'
  return 'The server had a problem comparing these colleges. Please try again in a moment.'
}

export async function loader({ request, url, context }: Route.LoaderArgs) {
  const api = apiFor(request)
  const { slugs, broken, category, q } = readQuery(url.searchParams)
  const tooMany = slugs.length > MAX_COLLEGES
  const chosen = tooMany ? [] : slugs

  let result: CompareResponse | null = null
  let problem: string | null = null
  if (chosen.length >= 2) {
    const answer = await safeCall(api.GET('/compare/', { params: { query: { slugs: chosen.join(','), category } } }))
    result = 'data' in answer ? ((answer.data as CompareResponse | undefined) ?? null) : null
    // 404: fewer than two of them have a page. Any that does is kept below.
    if (!result && answer.response.status !== 404) problem = problemText(answer.response.status)
  }
  const single = result || problem ? [] : (await Promise.all(chosen.map((slug) => getCollege(api, slug)))).filter((c) => c !== null)
  const columns = (result?.colleges ?? single).map((c) => ({ slug: c.slug, name: c.name, place: placeOf(c), isIndia: c.kind === 'INDIA' }))

  let found: Found = null
  if (q && columns.length < MAX_COLLEGES && !tooMany && !problem) {
    const list = await listColleges(api, { q, pageSize: RESULTS + columns.length }).catch(() => null)
    found = list && {
      items: list.items.filter((c) => !columns.some((x) => x.slug === c.slug)).slice(0, RESULTS),
      total: Number(list.total),
    }
  }

  return {
    category,
    q,
    searched: slugs.length > 0 || broken > 0 || q !== '',
    /** The first three of too many colleges, for the link that compares those. */
    firstThree: tooMany ? slugs.slice(0, MAX_COLLEGES) : null,
    columns,
    /** Colleges in the link that have no page (any more). */
    missing: broken + (problem ? 0 : chosen.length - columns.length),
    result,
    problem,
    found,
    brand: context.get(siteConfigContext)?.data?.brand.name ?? null,
  }
}

export default function Compare({ loaderData }: Route.ComponentProps) {
  const { category, q, firstThree, columns, missing, result, problem, found } = loaderData
  const navigation = useNavigation()
  const busy = navigation.state === 'loading' && navigation.location.pathname === PATH
  const slugs = columns.map((c) => c.slug)
  const sources = result?.colleges.flatMap((c) => c.sources.map((s) => ({ ...s, title: `${c.shortName ?? c.name}: ${s.title}` }))) ?? []
  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME]} current="Compare colleges" />
        <header className="page-head" style={{ paddingBottom: 20 }}>
          <h1>Compare colleges</h1>
          <p className="lead">Put two or three colleges side by side, in India or abroad: fees, seats, recognition and past closing ranks.</p>
        </header>
      </div>
      <div className="wrap compare" aria-busy={busy || undefined}>
        {firstThree && (
          <div className="callout" role="alert">
            <h3>You can compare up to {MAX_COLLEGES} colleges at a time</h3>
            <p>
              This link has more. <Link to={compareHref(firstThree, category)}>Compare the first {MAX_COLLEGES}</Link>
            </p>
          </div>
        )}
        {problem && (
          <div className="callout" role="alert">
            <h3>We could not compare these colleges</h3>
            <p>{problem}</p>
          </div>
        )}
        {missing > 0 && (
          <div className="callout" role="status">
            <h3>{missing === 1 ? 'One college in this link is' : `${missing} colleges in this link are`} not available</h3>
            <p>{result ? 'The others are compared below.' : 'Search for the colleges you want to compare.'}</p>
          </div>
        )}
        {result ? (
          <>
            {columns.some((c) => c.isIndia) && <CategoryForm key={category} slugs={slugs} category={category} />}
            <CompareTable data={result} category={category} />
            <Estimate text={result.meta.disclaimer.text} disclaimer={result.meta.disclaimer.key} style={{ marginTop: 16 }} />
            {columns.some((c) => !c.isIndia) && <Estimate disclaimer="FOREIGN_COLLEGES_NMC" />}
          </>
        ) : (
          columns.map((c) => (
            <div className="cmp-one" key={c.slug}>
              <span>
                <b>{c.name}</b>
                <span className="small muted">{c.place}</span>
              </span>
              <Link className="btn btn-secondary" to={compareHref([], category)} aria-label={`Remove ${c.name}`}>
                Remove
              </Link>
            </div>
          ))
        )}
        {columns.length < MAX_COLLEGES && !firstThree && !problem && (
          <AddCollege slugs={slugs} category={category} q={q} found={found} busy={busy && navigation.location.search.includes('q=')} />
        )}
        {sources.length > 0 && (
          <div className="cmp-sources">
            <SourcesList sources={sources} />
          </div>
        )}
      </div>
      <TalkToCounsellor source="COMPARE" context={{ category, ...(slugs.length ? { collegeSlugs: slugs } : {}) }} />
    </>
  )
}

/** Whose closing ranks to show. Choosing applies it at once; without JavaScript the button does. */
function CategoryForm({ slugs, category }: { slugs: string[]; category: Category }) {
  const navigate = useNavigate()
  return (
    <Form className="cmp-category" method="get" action={PATH}>
      <input type="hidden" name="slugs" value={slugs.join(',')} />
      <label htmlFor="cmp-category">Closing ranks for category</label>
      <select
        className="select"
        id="cmp-category"
        name="category"
        defaultValue={category}
        onChange={(e) => navigate(compareHref(slugs, e.target.value as Category), { preventScrollReset: true })}
      >
        {CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      <noscript>
        <button className="btn btn-secondary" type="submit">
          Show
        </button>
      </noscript>
    </Form>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
