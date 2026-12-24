import { Form, Link, redirect, useNavigation } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import { num } from '../../components/admin/colleges/data'
import type { BulkReady } from '../../components/admin/colleges/types'
import { loadOrThrow } from '../../components/admin/crud/runtime'
import { SectionError } from '../../components/admin/crud/SectionError'
import { failure as errorToast, failureMessage, useResultToast } from '../../components/admin/toast/toast'
import { formatNumber } from '../../components/shared/format'
import type { Route } from './+types/colleges-ready'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'Mark all ready | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

export const clientLoader = () => loadOrThrow<BulkReady>(adminApi.GET('/admin/colleges/bulk-ready'))

export async function clientAction({ request }: Route.ClientActionArgs): Promise<ApiFailure> {
  // The number shown on the page: the API refuses if the list has changed since.
  const expectedCount = Number((await request.formData()).get('expectedCount'))
  const result = await safeCall(adminApi.POST('/admin/colleges/bulk-ready', { body: { expectedCount } }))
  if ('data' in result && result.data) throw redirect(`/admin/colleges?saved=ready-${Number(result.data.marked)}`)
  return handleApiError(result)
}

const colleges = (n: number) => `${formatNumber(n)} ${n === 1 ? 'college' : 'colleges'}`

export default function CollegesReady({ loaderData, actionData }: Route.ComponentProps) {
  const { items } = loaderData
  const incomplete = num(loaderData.incomplete) ?? 0
  const busy = useNavigation().state !== 'idle'
  useResultToast(actionData, actionData && errorToast(failureMessage(actionData)))
  const back = (
    <Link className="btn btn-secondary" to="/admin/colleges">
      {items.length ? 'Cancel' : 'Back to colleges'}
    </Link>
  )
  return (
    <div className="adm-card">
      <h1 style={{ fontSize: '1.5rem', marginTop: 0 }}>Mark all complete colleges ready?</h1>
      {items.length === 0 ? (
        <p>No draft is complete yet, so there is nothing to mark ready.</p>
      ) : (
        <p>
          <strong>{colleges(items.length)}</strong> with nothing missing will go live on the public site. This covers every
          draft, not only the ones your filters show.
        </p>
      )}
      {incomplete > 0 && (
        <p>
          {colleges(incomplete)} with missing details will stay {incomplete === 1 ? 'a draft' : 'drafts'}.
        </p>
      )}
      {items.length > 0 && (
        <details style={{ margin: '16px 0' }}>
          <summary>See the {colleges(items.length)} going live</summary>
          <ul style={{ maxHeight: 360, overflowY: 'auto' }}>
            {items.map((c) => (
              <li key={c.id}>
                <Link to={`/admin/colleges/${c.id}`}>{c.name}</Link> ({[c.city, c.place].filter(Boolean).join(', ')})
              </li>
            ))}
          </ul>
        </details>
      )}
      {items.length === 0 ? (
        back
      ) : (
        <Form method="post">
          <input type="hidden" name="expectedCount" value={items.length} />
          <div className="adm-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Marking ready…' : `Mark ${colleges(items.length)} ready`}
            </button>
            {back}
          </div>
        </Form>
      )}
    </div>
  )
}
