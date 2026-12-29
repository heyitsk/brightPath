import { useEffect, useRef, useState } from 'react'
import { Form, Link, useFetcher, useLocation, useRouteLoaderData } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall } from '../../api/errors'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { SectionError } from '../../components/admin/crud/SectionError'
import { ChannelBanner, DeliveryBadges, EnquiryStatusBadge, EnquiryTags, PhoneOtpBanner } from '../../components/admin/enquiries/components'
import {
  assigneeFilterChoices,
  isStatus,
  loadAssignableStaff,
  n,
  NOBODY,
  SOURCE_LABEL,
  STATUS_LABEL,
  STATUSES,
} from '../../components/admin/enquiries/data'
import type { EnquiryList, EnquiryListItem, EnquiryStatus } from '../../components/admin/enquiries/types'
import { ENQUIRIES_HREF } from '../../components/admin/sections'
import { PageHead } from '../../components/admin/staff/common'
import { formatDateTimeIndia, formatNumber } from '../../components/shared/format'
import type { clientLoader as layoutLoader } from './layout'
import type { Route } from './+types/enquiries'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'Enquiries | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

const PAGE = 50
/** URL filters kept across tabs and pages. `status` is the tab, not one of these. */
const FILTERS = ['q', 'assignee'] as const
const FIELD_STYLE = { flex: '1 1 180px', minWidth: 160 }
const EMPTY: EnquiryList = { items: [], nextCursor: null, counts: {} }

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const sp = new URL(request.url).searchParams
  const get = (k: string) => sp.get(k)?.trim() || undefined
  const rawStatus = sp.get('status')
  const status: EnquiryStatus | null = isStatus(rawStatus) ? rawStatus : null
  const cursor = get('cursor')
  const query: Record<string, string> = {}
  for (const k of FILTERS) if (get(k)) query[k] = get(k) as string

  const listCall = safeCall(
    adminApi.GET('/admin/enquiries', {
      params: { query: { status: status ?? undefined, q: query.q, assignee: query.assignee, limit: PAGE, cursor } },
    }),
  )
  // "Load more" only needs the next rows, not the filter choices again.
  const [result, staff] = await Promise.all([listCall, cursor ? null : loadAssignableStaff()])
  const data = (result as { data?: EnquiryList }).data
  let qError: string | null = null
  let list = EMPTY
  if (result.response.ok && data) list = data
  else {
    const failure = handleApiError(result)
    // A search the API refuses (e.g. fewer than 4 digits of a phone) shows under the search box.
    if (failure.status === 422 && failure.fieldErrors.q) qError = failure.fieldErrors.q
    else throw new Response(failure.formError, { status: failure.status || 503 })
  }
  return { data: list, staff, status, query, qError }
}

export default function EnquiriesPage(props: Route.ComponentProps) {
  return (
    <RequireSection href={ENQUIRIES_HREF}>
      <Enquiries {...props} />
    </RequireSection>
  )
}

function Enquiries({ loaderData }: Route.ComponentProps) {
  const { data, staff, status, query, qError } = loaderData
  const layout = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')
  const { search } = useLocation()
  const filtered = Object.keys(query).length > 0
  const me = layout?.user ?? { id: '', name: 'Me' }

  // The inputs are uncontrolled, so put the URL's values back in after each navigation
  // (e.g. "Clear"). Not done with a `key` on the form: remounting it left stale copies in the DOM.
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const form = formRef.current
    if (!form) return
    for (const k of FILTERS) {
      const el = form.elements.namedItem(k)
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = query[k] ?? ''
    }
  }, [query])

  const href = (over: { status?: EnquiryStatus | null; assignee?: string }) => {
    const p = new URLSearchParams(query)
    const s = over.status === undefined ? status : over.status
    if (s) p.set('status', s)
    if (over.assignee !== undefined) p.set('assignee', over.assignee)
    const qs = p.toString()
    return qs ? `?${qs}` : ENQUIRIES_HREF
  }
  const total = Object.values(data.counts).reduce<number>((sum, v) => sum + n(v), 0)
  const assigneeOptions = assigneeFilterChoices({ staff, me })

  return (
    <>
      <PageHead title="Enquiries" />
      <p className="hint" style={{ marginTop: 8 }}>
        Students who asked for a call back, newest first. Every counsellor sees every enquiry; assigning one is only to
        show who is handling it.
      </p>

      <ChannelBanner channels={layout?.enquiryChannels ?? []} isAdmin={layout?.user.role === 'ADMIN'} />
      <PhoneOtpBanner state={layout?.phoneOtp ?? null} />

      <nav aria-label="Enquiry status" className="adm-actions adm-tabs" style={{ marginTop: 16 }}>
        <Link className="btn btn-secondary" to={href({ status: null })} aria-current={status === null ? 'page' : undefined}>
          All ({formatNumber(total)})
        </Link>
        {STATUSES.map((s) => (
          <Link key={s} className="btn btn-secondary" to={href({ status: s })} aria-current={s === status ? 'page' : undefined}>
            {STATUS_LABEL[s]} ({formatNumber(n(data.counts[s]))})
          </Link>
        ))}
      </nav>

      <Form method="get" className="adm-filters" ref={formRef}>
        {status && <input type="hidden" name="status" value={status} />}
        <div className={qError ? 'field err' : 'field'} style={{ ...FIELD_STYLE, flexBasis: 220 }}>
          <label htmlFor="f-q">Search</label>
          <input
            className="input"
            id="f-q"
            name="q"
            type="search"
            defaultValue={query.q ?? ''}
            placeholder="A name, or the last 4+ digits of a phone"
            aria-invalid={qError ? true : undefined}
            aria-describedby={qError ? 'f-q-err' : undefined}
          />
          {qError && (
            <p className="err-msg" id="f-q-err">
              {qError}
            </p>
          )}
        </div>
        <div className="field" style={FIELD_STYLE}>
          <label htmlFor="f-assignee">Assigned to</label>
          <select className="select" id="f-assignee" name="assignee" defaultValue={query.assignee ?? ''}>
            {assigneeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <button className="btn btn-secondary" type="submit">
          Filter
        </button>
        {filtered && (
          <Link className="btn btn-secondary" to={status ? `?status=${status}` : ENQUIRIES_HREF}>
            Clear
          </Link>
        )}
      </Form>
      <p className="adm-actions" style={{ marginTop: 8 }}>
        <Link to={href({ assignee: 'me' })} aria-current={query.assignee === 'me' ? 'true' : undefined}>
          Assigned to me
        </Link>
        <Link to={href({ assignee: 'none' })} aria-current={query.assignee === 'none' ? 'true' : undefined}>
          Unassigned
        </Link>
      </p>

      {qError ? null : data.items.length === 0 ? (
        <p style={{ marginTop: 24 }}>
          {filtered ? 'No enquiries match these filters.' : status ? 'No enquiries with this status.' : 'No enquiries yet.'}
        </p>
      ) : (
        <Results key={search} first={data.items} firstCursor={data.nextCursor} />
      )}
    </>
  )
}

type Page = Route.ComponentProps['loaderData']

/** The table and "Load more": fetched pages are appended; new filters remount it (key). */
function Results({ first, firstCursor }: { first: EnquiryListItem[]; firstCursor: string | null }) {
  const fetcher = useFetcher<Page>()
  const { search } = useLocation()
  const [kept, setKept] = useState<EnquiryListItem[]>([])
  const loading = fetcher.state !== 'idle'
  // While the next page loads, the previous fetch is already in `kept`, so do not show it twice.
  const latest = !loading && fetcher.data ? fetcher.data.data : null
  const items = [...first, ...kept, ...(latest?.items ?? [])]
  const cursor = fetcher.data ? fetcher.data.data.nextCursor : firstCursor

  const more = () => {
    if (!cursor) return
    if (latest) setKept((k) => [...k, ...latest.items])
    const p = new URLSearchParams(search)
    p.set('cursor', cursor)
    fetcher.load(`${ENQUIRIES_HREF}?${p.toString()}`)
  }

  return (
    <>
      <div className="tbl-wrap" style={{ marginTop: 16 }}>
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Phone</th>
              <th scope="col" className="hide-sm">
                City
              </th>
              <th scope="col">Status</th>
              <th scope="col" className="hide-sm">
                Assigned to
              </th>
              <th scope="col" className="hide-sm">
                Score and rank
              </th>
              <th scope="col" className="hide-sm">
                From
              </th>
              <th scope="col">Received</th>
              <th scope="col" className="hide-sm">
                Sent to
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((e) => (
              <tr key={e.id}>
                <td>
                  <Link to={`${ENQUIRIES_HREF}/${e.id}`}>{e.name}</Link>
                  <EnquiryTags isRepeat={e.isRepeat} anonymised={e.anonymised} />
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {e.phoneMasked ?? '–'}
                  {e.phoneVerified && (
                    <>
                      {' '}
                      <span className="adm-badge on">Confirmed</span>
                    </>
                  )}
                </td>
                <td className="hide-sm">{e.city ?? '–'}</td>
                <td>
                  <EnquiryStatusBadge status={e.status} />
                </td>
                <td className="hide-sm">{e.assignedTo?.name ?? NOBODY}</td>
                <td className="hide-sm">{e.rankSummary ?? '–'}</td>
                <td className="hide-sm">{SOURCE_LABEL[e.source]}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{formatDateTimeIndia(e.receivedAt)}</td>
                <td className="hide-sm">
                  <DeliveryBadges deliveries={e.deliveries} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cursor && (
        <p className="adm-pager">
          <button className="btn btn-secondary" type="button" onClick={more} disabled={loading}>
            {loading ? 'Loading…' : 'Load more'}
          </button>
        </p>
      )}
    </>
  )
}
