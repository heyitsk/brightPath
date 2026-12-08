import { useState, type ReactNode } from 'react'
import { Form, Link, redirect, useNavigation } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { SectionError } from '../../components/admin/crud/SectionError'
import { FieldNotes } from '../../components/admin/page-editor/fields'
import { isKind, KIND_OPTIONS, PAGES_HREF, type CreateBody } from '../../components/admin/pages/data'
import { LIMITS, SLUG_ERROR, SLUG_HINT } from '../../components/admin/pages/page-body'
import { failure as errorToast, failureMessage, useResultToast } from '../../components/admin/toast/toast'
import { isFixedKind, isSlug, legalSlugClash, pagePath, type PageKind } from '../../data/page-paths'
import type { Route } from './+types/pages-new'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'New page | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

const TAKEN = 'Another part of the site already uses this address. Choose a different slug.'

/** A new page starts as a draft; the rest is filled in on its edit page. */
export async function clientAction({ request }: Route.ClientActionArgs): Promise<ApiFailure> {
  const form = await request.formData()
  const text = (k: string) => String(form.get(k) ?? '').trim()
  const kind = form.get('kind')
  const body = { kind, slug: text('slug'), title: text('title') }

  const fieldErrors: Record<string, string> = {}
  if (!isKind(kind)) fieldErrors.kind = 'Choose what kind of page this is.'
  if (!isSlug(body.slug)) fieldErrors.slug = SLUG_ERROR
  else if (kind === 'LEGAL' && legalSlugClash(body.slug) === 'taken') fieldErrors.slug = TAKEN
  if (!body.title) fieldErrors.title = 'Give the page a title.'
  if (Object.keys(fieldErrors).length > 0 || !isKind(kind)) {
    return { status: 0, formError: 'Please fix the highlighted fields. Nothing was saved.', fieldErrors }
  }

  const result = await safeCall(adminApi.POST('/admin/pages', { body: { ...body, kind } satisfies CreateBody }))
  if ('data' in result && result.data) throw redirect(`${PAGES_HREF}/${result.data.page.id}?saved=created`)
  return handleApiError(result)
}

/** What the slug means for this kind of page, and the public address it will get. */
function slugHint(kind: PageKind | '', slug: string): ReactNode {
  if (!kind) return `${SLUG_HINT} Choose the kind first to see the public address.`
  if (isFixedKind(kind)) {
    return `Always shown at ${pagePath(kind, '')}, whatever the slug: here the slug only names the page. ${SLUG_HINT}`
  }
  const address = pagePath(kind, slug || 'your-slug')
  if (kind === 'LEGAL' && legalSlugClash(slug) === 'privacy') {
    return 'Our own privacy page at /privacy is always shown at this address, so a legal page with the slug "privacy" never appears on the site. Choose another slug.'
  }
  return (
    <>
      Public address: <code>{address}</code>. {SLUG_HINT} It can be changed until the page is first published.
    </>
  )
}

export default function PageNew({ actionData }: Route.ComponentProps) {
  const [kind, setKind] = useState<PageKind | ''>('')
  const [slug, setSlug] = useState('')
  const busy = useNavigation().state !== 'idle'
  const err = actionData?.fieldErrors ?? {}
  useResultToast(actionData, actionData && errorToast(failureMessage(actionData)))
  const slugError = err.slug ?? (kind === 'LEGAL' && legalSlugClash(slug) === 'taken' ? TAKEN : undefined)

  return (
    <RequireSection href={PAGES_HREF} write>
      <p>
        <Link to={PAGES_HREF}>← Pages & guides</Link>
      </p>
      <h1 style={{ marginTop: 0 }}>New page</h1>
      <p className="hint">It is saved as a draft. You write the text, sources and search details on the next page.</p>
      <Form method="post" className="adm-form" noValidate>
        <div className={err.kind ? 'field err' : 'field'}>
          <label htmlFor="np-kind">Kind *</label>
          <select
            className="select"
            id="np-kind"
            name="kind"
            value={kind}
            onChange={(e) => setKind(isKind(e.target.value) ? e.target.value : '')}
            aria-invalid={err.kind ? true : undefined}
            aria-describedby="np-kind-hint"
          >
            <option value="">Choose…</option>
            {KIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <FieldNotes
            id="np-kind"
            hint="Legal is for terms, the grievance officer, a disclaimer and similar pages. A guide is a NEET guide under /neet. The kind cannot be changed later."
            error={err.kind}
          />
        </div>
        <div className={slugError ? 'field err' : 'field'}>
          <label htmlFor="np-slug">Slug *</label>
          <input
            className="input"
            id="np-slug"
            name="slug"
            value={slug}
            onChange={(e) => setSlug(e.target.value.trim().toLowerCase())}
            maxLength={LIMITS.slug}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={slugError ? true : undefined}
            aria-describedby={slugError ? 'np-slug-hint np-slug-err' : 'np-slug-hint'}
          />
          <FieldNotes id="np-slug" hint={slugHint(kind, slug)} error={slugError} />
        </div>
        <div className={err.title ? 'field err' : 'field'}>
          <label htmlFor="np-title">Title *</label>
          <input
            className="input"
            id="np-title"
            name="title"
            maxLength={LIMITS.title}
            autoComplete="off"
            aria-invalid={err.title ? true : undefined}
            aria-describedby={err.title ? 'np-title-err' : undefined}
          />
          <FieldNotes id="np-title" error={err.title} />
        </div>
        <div className="adm-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create draft'}
          </button>
          <Link className="btn btn-secondary" to={PAGES_HREF}>
            Cancel
          </Link>
        </div>
      </Form>
    </RequireSection>
  )
}
