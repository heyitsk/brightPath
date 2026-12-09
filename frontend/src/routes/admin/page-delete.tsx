import { Form, Link, redirect, useNavigation } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { SectionError } from '../../components/admin/crud/SectionError'
import { canDelete, loadPage, PAGES_HREF } from '../../components/admin/pages/data'
import { failure as errorToast, failureMessage, useResultToast } from '../../components/admin/toast/toast'
import { KIND_LABEL } from '../../data/page-paths'
import type { Route } from './+types/page-delete'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'Delete page | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

const NOT_DELETABLE = 'This page has been published, so it cannot be deleted. Unpublish it on its page instead; the text is kept as a draft.'

/** Only a page that was never published can be deleted; any other is refused here, as the API would (409). */
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const { page } = await loadPage(params.id)
  if (!canDelete(page)) throw new Response(NOT_DELETABLE, { status: 409 })
  return { page }
}

export async function clientAction({ params }: Route.ClientActionArgs): Promise<ApiFailure> {
  const result = await safeCall(adminApi.DELETE('/admin/pages/{id}', { params: { path: { id: params.id } } }))
  if (result.response.ok) throw redirect(`${PAGES_HREF}?saved=deleted`)
  const failure = handleApiError(result)
  // Published in the meantime (by someone else): the API refuses, so say what to do instead.
  if (failure.status === 409) failure.formError = NOT_DELETABLE
  return failure
}

export default function PageDelete({ loaderData, actionData }: Route.ComponentProps) {
  const { page } = loaderData
  const busy = useNavigation().state !== 'idle'
  useResultToast(actionData, actionData && errorToast(failureMessage(actionData)))
  return (
    <RequireSection href={PAGES_HREF} write>
      <div className="adm-card">
        <h1 style={{ fontSize: '1.5rem', marginTop: 0 }}>Delete this draft?</h1>
        <p>
          <strong style={{ overflowWrap: 'anywhere' }}>{page.title}</strong> ({KIND_LABEL[page.kind]}) will be removed with its text
          {page.kind === 'GUIDE' ? ', sources and FAQs' : ' and sources'}. This cannot be undone.
        </p>
        {actionData?.status === 409 && (
          <p>
            <Link to={`${PAGES_HREF}/${page.id}`}>Go to the page to unpublish it</Link>
          </p>
        )}
        <Form method="post">
          <div className="adm-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Deleting…' : 'Delete draft'}
            </button>
            <Link className="btn btn-secondary" to={`${PAGES_HREF}/${page.id}`}>
              Cancel
            </Link>
          </div>
        </Form>
      </div>
    </RequireSection>
  )
}
