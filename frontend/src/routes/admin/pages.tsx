import { useEffect, useRef } from 'react'
import { Form, Link, useRouteLoaderData } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { loadOrThrow } from '../../components/admin/crud/runtime'
import { SectionError } from '../../components/admin/crud/SectionError'
import type { Opt } from '../../components/admin/crud/types'
import { showDate } from '../../components/admin/crud/util'
import { StatusBadge } from '../../components/admin/page-editor/fields'
import { isKind, isStatus, KIND_OPTIONS, PAGES_HREF, STATUS_OPTIONS, type PageList, type PageListItem } from '../../components/admin/pages/data'
import { canWrite } from '../../components/admin/sections'
import { EmptyState, PageHead } from '../../components/admin/staff/common'
import { success, useResultToast } from '../../components/admin/toast/toast'
import { KIND_LABEL, legalSlugClash, pagePath } from '../../data/page-paths'
import type { Route } from './+types/pages'
import type { clientLoader as layoutLoader } from './layout'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'Pages & guides | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

const FILTERS = ['kind', 'status'] as const

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const sp = new URL(request.url).searchParams
  const kind = sp.get('kind')
  const status = sp.get('status')
  const data = await loadOrThrow<PageList>(
    adminApi.GET('/admin/pages', {
      params: { query: { kind: isKind(kind) ? kind : undefined, status: isStatus(status) ? status : undefined } },
    }),
  )
  const query: Record<string, string> = {}
  if (isKind(kind)) query.kind = kind
  if (isStatus(status)) query.status = status
  return { items: data.items, query, saved: sp.get('saved') }
}

export default function Pages({ loaderData }: Route.ComponentProps) {
  const { items, query, saved } = loaderData
  const role = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')?.user.role
  const writer = !!role && canWrite(role, PAGES_HREF)
  useResultToast(saved, saved === 'deleted' ? success('Page deleted.') : null)
  const filtered = Object.keys(query).length > 0
  // The selects are uncontrolled, so put the URL's values back in after each navigation
  // (e.g. "Clear"). Not done with a `key` on the form: remounting it left stale copies in the DOM.
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const form = formRef.current
    if (!form) return
    for (const k of FILTERS) {
      const el = form.elements.namedItem(k)
      if (el instanceof HTMLSelectElement) el.value = query[k] ?? ''
    }
  }, [query])
  const select = (name: (typeof FILTERS)[number], label: string, options: Opt[]) => (
    <div className="field">
      <label htmlFor={`f-${name}`}>{label}</label>
      <select className="select" id={`f-${name}`} name={name} defaultValue={query[name] ?? ''}>
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <RequireSection href={PAGES_HREF}>
      <PageHead title="Pages & guides" action={writer ? { to: `${PAGES_HREF}/new`, label: 'New page' } : undefined} />
      <p className="hint">
        About, Contact, How we check, legal pages and NEET guides. A page is on the site only once it is published (and the
        site is launched). Menus and the footer link only to published pages.
      </p>

      <Form method="get" className="adm-filters" ref={formRef}>
        {select('kind', 'Kind', KIND_OPTIONS)}
        {select('status', 'Status', STATUS_OPTIONS)}
        <button className="btn btn-secondary" type="submit">
          Filter
        </button>
        {filtered && (
          <Link className="btn btn-secondary" to={PAGES_HREF}>
            Clear
          </Link>
        )}
      </Form>

      {items.length === 0 ? (
        <EmptyState items="pages" filtered={filtered} />
      ) : (
        <div className="tbl-wrap" style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Kind</th>
                <th className="hide-sm">Public address</th>
                <th>Status</th>
                <th className="hide-sm">Last changed</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td style={{ overflowWrap: 'anywhere' }}>
                    <Link to={`${PAGES_HREF}/${p.id}`}>{p.title}</Link>
                  </td>
                  <td>{KIND_LABEL[p.kind]}</td>
                  <td className="hide-sm">
                    <Address page={p} />
                  </td>
                  <td>
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="hide-sm" style={{ whiteSpace: 'nowrap' }}>
                    {showDate(p.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </RequireSection>
  )
}

/** The page's public address, with a warning when one of the site's own pages has it. */
function Address({ page }: { page: PageListItem }) {
  const clash = page.kind === 'LEGAL' ? legalSlugClash(page.slug) : null
  return (
    <>
      <code style={{ overflowWrap: 'anywhere' }}>{pagePath(page.kind, page.slug)}</code>
      {clash && (
        <span className="adm-badge off" style={{ marginLeft: 8 }} title="The site's own page at this address is shown instead.">
          Not shown
        </span>
      )}
    </>
  )
}
