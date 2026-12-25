import { useState } from 'react'
import { Form, Link, redirect, useNavigate } from 'react-router'
import { apiFor } from '../api/client.server'
import { siteConfigContext } from '../api/site-config.server'
import { Icon } from '../components/Icon'
import { CollegeRecord } from '../components/college/CollegeRecord'
import { COLLEGE_TYPES as TYPES } from '../components/college/college-data'
import { Crumbs } from '../components/shared/Crumbs'
import { Estimate } from '../components/shared/Estimate'
import { formatNumber } from '../components/shared/format'
import { HOME } from '../components/shared/home'
import { PageError } from '../components/shared/PageError'
import { TalkToCounsellor } from '../components/site/TalkToCounsellor'
import { listColleges, type CollegeListQuery } from '../data/colleges'
import { canonicalUrl } from '../site'
import collegesStyles from '../styles/pages/colleges.css?url'
import type { Route } from './+types/colleges'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: collegesStyles }]

const PATH = '/colleges'
const PAGE_SIZE = 24
/** The API refuses a higher page number or a longer search. */
const MAX_PAGE = 1000
const MAX_Q = 100

/* Filter values as they appear in the URL (types: COLLEGE_TYPES). */
type Type = keyof typeof TYPES
const TYPE_KEYS = Object.keys(TYPES) as Type[]

const BUDGETS = {
  'under-10-lakh': { label: 'Under ₹10 lakh', minFeeInr: undefined, maxFeeInr: 1_000_000 },
  '10-50-lakh': { label: '₹10 lakh to ₹50 lakh', minFeeInr: 1_000_000, maxFeeInr: 5_000_000 },
  '50-lakh-1-crore': { label: '₹50 lakh to ₹1 crore', minFeeInr: 5_000_000, maxFeeInr: 10_000_000 },
  'above-1-crore': { label: 'Above ₹1 crore', minFeeInr: 10_000_000, maxFeeInr: undefined },
} as const
type Budget = keyof typeof BUDGETS

const SORTS = { name: 'Name, A to Z', fee_asc: 'Fees, lowest first', fee_desc: 'Fees, highest first' } as const
type Sort = keyof typeof SORTS

/** The filters as the page uses them: empty string means "not set". */
type Filters = { q: string; country: string; state: string; type: Type | ''; budget: Budget | ''; sort: Sort }
/** `country` for every foreign college; '' is India, anything else a country's slug. */
const ABROAD = 'abroad'

/** The value when it is one of the options, else ''. */
const pick = <K extends string>(options: Record<K, unknown>, value: string | null): K | '' =>
  value !== null && Object.hasOwn(options, value) ? (value as K) : ''

function readFilters(p: URLSearchParams): Filters {
  return {
    // Null characters and an emoji cut in half at the limit would make the API call fail.
    q: (p.get('q') ?? '')
      .replaceAll('\0', '')
      .trim()
      .slice(0, MAX_Q)
      .replace(/[\uD800-\uDBFF]$/, ''),
    country: p.get('country') ?? '',
    state: p.get('state') ?? '',
    type: pick(TYPES, p.get('type')),
    budget: pick(BUDGETS, p.get('budget')),
    sort: pick(SORTS, p.get('sort')) || 'name',
  }
}

function readPage(value: string | null): number {
  return value && /^\d+$/.test(value) ? Math.min(Math.max(Number(value), 1), MAX_PAGE) : 1
}

function toQuery(f: Filters, page: number): CollegeListQuery {
  return {
    kind: f.country ? 'ABROAD' : 'INDIA',
    country: f.country && f.country !== ABROAD ? f.country : undefined,
    page,
    pageSize: PAGE_SIZE,
    sort: f.sort,
    q: f.q || undefined,
    state: f.state || undefined,
    ownership: f.type ? TYPES[f.type].ownership : undefined,
    minFeeInr: f.budget ? BUDGETS[f.budget].minFeeInr : undefined,
    maxFeeInr: f.budget ? BUDGETS[f.budget].maxFeeInr : undefined,
  }
}

/** A link to this page with the given filters; defaults are left out so links stay short. */
function hrefFor(f: Filters, page = 1): string {
  const p = new URLSearchParams()
  if (f.q) p.set('q', f.q)
  if (f.country) p.set('country', f.country)
  if (f.state) p.set('state', f.state)
  if (f.type) p.set('type', f.type)
  if (f.budget) p.set('budget', f.budget)
  if (f.sort !== 'name') p.set('sort', f.sort)
  if (page > 1) p.set('page', String(page))
  const qs = p.toString()
  return qs ? `${PATH}?${qs}` : PATH
}

/** Narrowed within its country (or within India). */
const isFiltered = (f: Filters) => Boolean(f.q || f.state || f.type || f.budget)
/** The same country's full list. */
const clearHref = ({ country }: Filters) => hrefFor({ q: '', country, state: '', type: '', budget: '', sort: 'name' })

/** Ready colleges from GET /colleges/ (Indian ones, or foreign ones with ?country=), with the filter choices and their counts. */
export async function loader({ request, url, context }: Route.LoaderArgs) {
  const api = apiFor(request)
  const filters = readFilters(url.searchParams)
  const abroad = filters.country !== ''
  // facets.ownership also counts foreign colleges, so each type's count is asked for on its own.
  const [all, ...ofType] = await Promise.all([
    listColleges(api, { kind: 'INDIA', pageSize: 1 }),
    // Only a count: without it the page still works.
    ...(abroad ? [] : TYPE_KEYS).map((t) =>
      listColleges(api, { kind: 'INDIA', ownership: TYPES[t].ownership, pageSize: 1 }).catch(() => null),
    ),
  ])
  const countries = all.facets.countries
    .map((c) => ({ value: c.slug, label: c.name, count: Number(c.count) }))
    .filter((c) => c.count > 0)
    .sort((a, b) => a.label.localeCompare(b.label, 'en'))
  // No foreign college is live: the page is the list of Indian colleges.
  if (abroad && countries.length === 0) {
    const params = new URLSearchParams(url.searchParams)
    params.delete('country')
    throw redirect(params.size ? `${PATH}?${params}` : PATH)
  }
  const country = countries.find((c) => c.value === filters.country)
  if (abroad) {
    // The states and types are India's.
    filters.state = ''
    filters.type = ''
    if (!country) filters.country = ABROAD
  }
  const states = all.facets.states
    .map((s) => ({ value: s.slug, label: s.name, count: Number(s.count) }))
    .filter((s) => s.count > 0)
    .sort((a, b) => a.label.localeCompare(b.label, 'en'))
  // When a count failed, no type shows one; a type is left out only when its count really is 0.
  const counted = ofType.every((list) => list !== null)
  const types = ofType.flatMap((list, i): Option[] => {
    if (list && Number(list.total) === 0) return []
    return [{ value: TYPE_KEYS[i], label: TYPES[TYPE_KEYS[i]].label, count: counted ? Number(list?.total) : undefined }]
  })

  if (!states.some((s) => s.value === filters.state)) filters.state = ''
  const page = readPage(url.searchParams.get('page'))
  const list = await listColleges(api, toQuery(filters, page))
  const pages = Number(list.totalPages)
  if (page > pages) {
    const params = new URLSearchParams(url.searchParams)
    params.set('page', String(pages))
    throw redirect(`${PATH}?${params}`)
  }

  const filtered = abroad || isFiltered(filters)
  return {
    filters,
    filtered,
    colleges: list.items,
    total: Number(list.total),
    allTotal: abroad ? (country?.count ?? countries.reduce((sum, c) => sum + c.count, 0)) : Number(all.total),
    page,
    pages,
    countries,
    states,
    types,
    heading: `MBBS colleges ${!abroad ? 'in India' : country ? `in ${country.label}` : 'abroad'}`,
    brand: context.get(siteConfigContext)?.data?.brand.name ?? null,
    // Later pages of the plain list are pages of their own; a filtered view points at the plain list.
    canonical: canonicalUrl(!filtered && page > 1 ? `${PATH}?page=${page}` : PATH),
  }
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

const ABROAD_INTRO = 'Total fees for the whole course, WDOMS listing and NMC 2021 rules, with the date we checked.'

export const meta: Route.MetaFunction = ({ data: page }) => {
  const abroad = Boolean(page?.filters.country)
  const title = page && abroad ? page.heading : 'MBBS colleges in India: fees, seats and NMC status'
  if (!page) return [{ title }]
  return [
    { title: page.brand ? `${title} | ${page.brand}` : title },
    {
      name: 'description',
      content: abroad
        ? `${page.heading}. ${ABROAD_INTRO}`
        : 'Compare MBBS colleges in India by state, type and total fees, with seats and NMC recognition checked by our team and the date we checked.',
    },
    { tagName: 'link', rel: 'canonical', href: page.canonical },
    ...(page.filtered ? [{ name: 'robots', content: 'noindex,follow' }] : []),
  ]
}

const collegeWord = (n: number) => (n === 1 ? 'college' : 'colleges')

export default function Colleges({ loaderData }: Route.ComponentProps) {
  const { filters, filtered, colleges, total, allTotal, page, pages, countries, states, types, heading } = loaderData
  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME]} current="Colleges" />
        <header className="page-head" style={{ paddingBottom: 20 }}>
          <h1>{heading}</h1>
          {filters.country ? (
            <>
              <p className="lead">{ABROAD_INTRO}</p>
              <Estimate disclaimer="FOREIGN_COLLEGES_NMC" />
            </>
          ) : (
            <p className="lead">
              Every college here has been checked by our team: total fees, MBBS seats and NMC recognition, with the date we
              checked.
            </p>
          )}
        </header>
      </div>

      <div className="wrap college-list">
        <CollegeFilters filters={filters} countries={countries} states={states} types={types} />
        <div>
          <h2 className="college-count" role="status">
            {filtered && `${formatNumber(total)} of `}
            {formatNumber(allTotal)} {collegeWord(allTotal)}
          </h2>
          {isFiltered(filters) && <ActiveFilters filters={filters} states={states} />}
          {colleges.length > 0 ? (
            <ul className="records">
              {colleges.map((c) => (
                <CollegeRecord key={c.slug} c={c} />
              ))}
            </ul>
          ) : (
            <div className="college-empty">
              <h2>No colleges match these filters.</h2>
              <p>
                <Link to={clearHref(filters)}>Clear all filters</Link>
              </p>
            </div>
          )}
          {pages > 1 && <Pager filters={filters} page={page} pages={pages} />}
        </div>
      </div>
      {/* The API has no source of its own for this list; the enquiry's page URL tells it from a college page. */}
      <TalkToCounsellor source="COLLEGE_PAGE" />
    </>
  )
}

type Option = { value: string; label: string; count?: number }

const BUDGET_OPTIONS: Option[] = Object.entries(BUDGETS).map(([value, b]) => ({ value, label: b.label }))

function CollegeFilters(props: { filters: Filters; countries: Option[]; states: Option[]; types: Option[] }) {
  const { filters, countries, states, types } = props
  const navigate = useNavigate()
  // Controlled, and synced when the loader's filters change (chips, "Clear all", back button).
  const [form, setForm] = useState(filters)
  const [shown, setShown] = useState(filters)
  if (shown !== filters) {
    setShown(filters)
    setForm(filters)
  }
  const active = [filters.country, filters.type, filters.state, filters.budget].filter(Boolean).length

  /** Choosing a filter or a sort order applies it at once; without JavaScript the button does. */
  function apply(change: Partial<Filters>) {
    const next = { ...form, ...change }
    setForm(next)
    navigate(hrefFor({ ...next, q: next.q.trim() }), { preventScrollReset: true })
  }

  return (
    <Form
      className="visa security college-filters"
      method="get"
      action={PATH}
      aria-label="Search and filter colleges"
      onSubmit={(e) => {
        e.preventDefault()
        apply({})
      }}
    >
      <div className="field">
        <label htmlFor="college-q">Search</label>
        <input
          className="input"
          id="college-q"
          name="q"
          type="search"
          maxLength={MAX_Q}
          placeholder="College, short name or city"
          aria-describedby="college-q-hint"
          value={form.q}
          onChange={(e) => setForm({ ...form, q: e.target.value })}
        />
        <p className="hint" id="college-q-hint">
          Type one name or city{!filters.country && ', for example KGMU or Lucknow'}.
        </p>
      </div>
      <div className="field">
        <label htmlFor="college-sort">Sort by</label>
        <select
          className="select"
          id="college-sort"
          name="sort"
          value={form.sort}
          onChange={(e) => apply({ sort: e.target.value as Sort })}
        >
          {Object.entries(SORTS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <details className="filters-toggle">
        <summary className="btn btn-secondary btn-block">
          Filters ({active}) <Icon name="chevron" />
        </summary>
      </details>
      <div className="filters-body">
        {countries.length > 0 && (
          <Choices
            legend="Country"
            name="country"
            none="India"
            options={[{ value: ABROAD, label: 'All countries abroad' }, ...countries]}
            value={form.country}
            onPick={(v) => apply({ country: v, state: '', type: '' })}
          />
        )}
        {!filters.country && (
          <>
            <Choices legend="Type" name="type" options={types} value={form.type} onPick={(v) => apply({ type: v as Type | '' })} />
            <Choices legend="State" name="state" options={states} value={form.state} onPick={(v) => apply({ state: v })} />
          </>
        )}
        <Choices
          legend="Budget, whole course"
          name="budget"
          options={BUDGET_OPTIONS}
          value={form.budget}
          onPick={(v) => apply({ budget: v as Budget | '' })}
        />
      </div>
      <button className="btn btn-primary btn-block" type="submit">
        Show colleges <Icon name="arrow" />
      </button>
    </Form>
  )
}

function Choices(props: {
  legend: string
  name: string
  /** The choice for "not set". */
  none?: string
  options: Option[]
  value: string
  onPick: (value: string) => void
}) {
  const { legend, name, none = 'All', options, value, onPick } = props
  return (
    <fieldset>
      <legend className="legend">{legend}</legend>
      {[{ value: '', label: none } as Option, ...options].map((o) => (
        <label className="check" key={o.value}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onPick(o.value)} />
          <span>
            {o.label}
            {o.count !== undefined && ` (${formatNumber(o.count)})`}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** One removable chip per active filter, then "Clear all". */
function ActiveFilters({ filters, states }: { filters: Filters; states: Option[] }) {
  const chips = [
    filters.q && { label: `“${filters.q}”`, without: { ...filters, q: '' } },
    filters.type && { label: TYPES[filters.type].label, without: { ...filters, type: '' as const } },
    filters.state && {
      label: states.find((s) => s.value === filters.state)?.label ?? filters.state,
      without: { ...filters, state: '' },
    },
    filters.budget && { label: BUDGETS[filters.budget].label, without: { ...filters, budget: '' as const } },
  ].filter((c) => c !== '')
  return (
    <div className="chips">
      {chips.map((c) => (
        <Link className="chip" key={c.label} to={hrefFor(c.without)} aria-label={`Remove filter: ${c.label}`} preventScrollReset>
          <span>
            {c.label} <Icon name="close" size={16} />
          </span>
        </Link>
      ))}
      <Link className="clear-all" to={clearHref(filters)} preventScrollReset>
        Clear all
      </Link>
    </div>
  )
}

/** Previous, 1 2 3 … last, Next: the first, the last and two pages either side of this one. */
function Pager({ filters, page, pages }: { filters: Filters; page: number; pages: number }) {
  const numbers = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (n) => n === 1 || n === pages || Math.abs(n - page) <= 2,
  )
  return (
    <nav className="college-pager" aria-label="Pages">
      <ul>
        {page > 1 && (
          <li>
            <Link className="btn btn-secondary" to={hrefFor(filters, page - 1)}>
              Previous
            </Link>
          </li>
        )}
        {numbers.flatMap((n, i) => [
          ...(i > 0 && n - numbers[i - 1] > 1 ? [<li key={`gap-${n}`}>…</li>] : []),
          <li key={n}>
            <Link
              className="btn btn-secondary"
              to={hrefFor(filters, n)}
              aria-label={`Page ${n}`}
              aria-current={n === page ? 'page' : undefined}
            >
              {n}
            </Link>
          </li>,
        ])}
        {page < pages && (
          <li>
            <Link className="btn btn-secondary" to={hrefFor(filters, page + 1)}>
              Next
            </Link>
          </li>
        )}
      </ul>
    </nav>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
