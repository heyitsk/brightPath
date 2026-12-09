import { useEffect, useRef, type ReactNode } from 'react'
import { Form, Link, useNavigation, useRouteLoaderData } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import { loadSourceOptions } from '../../components/admin/colleges/data'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { SectionError } from '../../components/admin/crud/SectionError'
import { showDate, today } from '../../components/admin/crud/util'
import { FaqEditor } from '../../components/admin/faqs/FaqEditor'
import { saveFaqs } from '../../components/admin/faqs/faq-body'
import { Facts } from '../../components/admin/neet/common'
import { cpId, fieldsOf } from '../../components/admin/page-editor/body'
import { ContentField, FieldNotes, StatusBadge } from '../../components/admin/page-editor/fields'
import { PublishPanel } from '../../components/admin/page-editor/PublishPanel'
import { SourceRows } from '../../components/admin/page-editor/rows'
import { canDelete, loadPage, PAGES_HREF, type AdminPage } from '../../components/admin/pages/data'
import {
  anchorName,
  diffPage,
  LIMITS,
  PAGE_PARTS,
  partOf,
  partSnapshot,
  readPart,
  SLUG_HINT,
  splitPageErrors,
  storedBody,
  type PagePart,
} from '../../components/admin/pages/page-body'
import { canWrite } from '../../components/admin/sections'
import { failure as errorToast, failureMessage, success, useResultToast } from '../../components/admin/toast/toast'
import { resetForm } from '../../components/shared/reset-form'
import { isFixedKind, KIND_LABEL, legalSlugClash, pagePath } from '../../data/page-paths'
import type { Route } from './+types/page-edit'
import type { clientLoader as layoutLoader } from './layout'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.page.page.title ?? 'Page'} | Admin` },
  { name: 'robots', content: 'noindex, nofollow' },
]

export async function clientLoader({ params, request }: Route.ClientLoaderArgs) {
  const [page, sources] = await Promise.all([loadPage(params.id), loadSourceOptions()])
  return { page, sources, saved: new URL(request.url).searchParams.get('saved') }
}

/** Which form a result came from: field errors show in that form; the message is a toast. */
type Part = PagePart | 'publish' | 'faqs'
type Done = { ok: true; part: Part; message: string; at: number }
type Failed = ApiFailure & { ok: false; part: Part; reasons?: string[]; at: number }

const SAVED: Record<PagePart, string> = {
  text: 'Text saved.',
  sources: 'Sources saved.',
  meta: 'Search details and order saved.',
}

/** Every button names its intent; page forms also name their part, so only that part is sent. */
export async function clientAction({ params, request }: Route.ClientActionArgs): Promise<Done | Failed> {
  const at = Date.now()
  const id = params.id
  const path = { id }
  const form = await request.formData()
  const intent = String(form.get('intent') ?? '')
  const ok = (part: Part, message: string): Done => ({ ok: true, part, message, at })
  const fail = (part: Part, formError: string, fieldErrors: Record<string, string> = {}): Failed => ({
    ok: false,
    status: 0,
    formError,
    fieldErrors,
    part,
    at,
  })

  if (intent === 'publish' || intent === 'unpublish') {
    const result = await safeCall(
      intent === 'publish'
        ? adminApi.POST('/admin/pages/{id}/publish', { params: { path } })
        : adminApi.POST('/admin/pages/{id}/unpublish', { params: { path } }),
    )
    if (result.response.ok) {
      return ok(
        'publish',
        intent === 'publish'
          ? 'Published. Its address is now fixed.'
          : 'Unpublished. The page is a draft again and is no longer on the site.',
      )
    }
    const failure = handleApiError(result)
    // Publish refused: one plain message per missing detail.
    return { ...failure, ok: false, part: 'publish', at, reasons: fieldsOf(result.error).map((f) => f.message) }
  }

  if (intent === 'faqs') {
    const result = await safeCall(saveFaqs('GUIDE', id, form))
    if (result.response.ok) return ok('faqs', 'FAQs saved.')
    return { ...handleApiError(result), ok: false, part: 'faqs', at }
  }

  if (intent === 'content') {
    const part = PAGE_PARTS.find((p) => p === form.get('part'))
    if (!part) return fail('text', 'Unknown part of the page.')
    const inputs = new Set([...form.keys()])
    const read = readPart(part, form)
    if (Object.keys(read.fieldErrors).length > 0) {
      return fail(part, 'Please fix the highlighted fields. Nothing was saved.', read.fieldErrors)
    }
    // Compared with a fresh copy, not the page: someone else may have saved in the meantime.
    const stored = (await loadPage(id)).page
    const change = diffPage(read.body, stored)
    if (!change) return fail(part, 'Nothing was changed.')

    const result = await safeCall(adminApi.PATCH('/admin/pages/{id}', { params: { path }, body: change.body }))
    if (result.response.ok) return ok(part, SAVED[part])

    const failure = handleApiError(result)
    const { byField, rest } = splitPageErrors(failure.fieldErrors, part, inputs)
    // Problems with no input in this form, and the reason a published page refuses, go in the toast.
    const published = stored.status === 'PUBLISHED' && failure.status === 422
    const reasons = published
      ? [...rest, 'This page is published, so it cannot be saved with a required detail missing. Unpublish it first if you need to.']
      : rest
    return { ...failure, ok: false, fieldErrors: byField, part, at, reasons }
  }

  return fail('text', 'Unknown action.')
}

export default function PageEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { page, sources, saved } = loaderData
  const role = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')?.user.role
  const readOnly = !role || !canWrite(role, PAGES_HREF)
  const failed = actionData && !actionData.ok ? actionData : undefined
  const failFor = (part: Part) => (failed?.part === part ? failed : undefined)
  useResultToast(actionData, actionData && toastOf(actionData))
  useResultToast(saved, saved === 'created' ? success('Draft created. Write the page below.') : null)
  const p = page.page
  const guide = p.kind === 'GUIDE'
  const publicHref = pagePath(p.kind, p.slug)
  const clash = p.kind === 'LEGAL' ? legalSlugClash(p.slug) : null

  return (
    <RequireSection href={PAGES_HREF}>
      <p>
        <Link to={PAGES_HREF}>← Pages & guides</Link>
      </p>
      <h1 style={{ marginTop: 0, overflowWrap: 'anywhere' }}>{p.title}</h1>
      <Facts
        rows={[
          ['Kind', KIND_LABEL[p.kind]],
          ['Status', <StatusBadge key="s" status={p.status} />],
          ['Public address', publicHref],
          ['Published', showDate(p.publishedAt)],
          ['Last changed', showDate(p.updatedAt)],
        ]}
      />
      {clash && (
        <p className="callout" role="note">
          {clash === 'privacy'
            ? 'The site always shows its own privacy page at /privacy, so this page never appears there.'
            : `Another part of the site uses ${publicHref}, so this page is not shown there.`}{' '}
          {p.slugLocked ? 'Its slug is fixed now; make a new page with another slug.' : 'Change the slug below.'}
        </p>
      )}

      <h2>Ready to publish</h2>
      <PublishPanel
        status={p.status}
        missing={page.missing}
        anchorOf={(field) => (partOf(field) ? cpId(anchorName(field)) : undefined)}
        previewHref={publicHref}
        readOnly={readOnly}
      />

      <h2 style={{ marginTop: 32 }}>Text</h2>
      <PartForm part="text" page={page} failure={failFor('text')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <ContentField name="title" label="Title" value={v.title} maxLength={LIMITS.title} error={err.title} />
            <SlugField value={v.slug} locked={p.slugLocked} fixedAddress={isFixedKind(p.kind) ? publicHref : null} error={err.slug} />
            <ContentField
              name="summary"
              label="Summary"
              value={v.summary ?? ''}
              rows={2}
              markdown
              maxLength={LIMITS.summary}
              error={err.summary}
              hint={`One or two lines under the title and on guide cards.${guide ? ' Needed to publish a guide.' : ''}`}
            />
            <ContentField name="body" label="Page text" value={v.body ?? ''} rows={18} markdown maxLength={LIMITS.body} error={err.body} hint="Needed to publish." />
            <ContentField name="authorName" label="Written by" value={v.authorName ?? ''} maxLength={LIMITS.authorName} error={err.authorName} hint="Shown under the title. Optional." />
            <ContentField name="reviewedBy" label="Reviewed by" value={v.reviewedBy ?? ''} maxLength={LIMITS.reviewedBy} error={err.reviewedBy} hint="Shown under the title. Optional." />
          </>
        )}
      </PartForm>

      <h2 style={{ marginTop: 32 }}>Sources and checks</h2>
      <PartForm part="sources" page={page} failure={failFor('sources')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <SourceRows saved={p.sources} options={sources} errors={err} max={LIMITS.sources} />
            <ContentField
              name="lastCheckedAt"
              label="Whole page last checked on"
              type="date"
              max={today()}
              value={v.lastCheckedAt ?? ''}
              error={err.lastCheckedAt}
              hint={`When the whole page was last checked against its sources. Not in the future.${guide ? ' A guide needs it, and at least one source, to be published.' : ''}`}
            />
          </>
        )}
      </PartForm>

      <h2 style={{ marginTop: 32 }}>Search title, description and order</h2>
      <PartForm part="meta" page={page} failure={failFor('meta')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <ContentField name="seoTitle" label="Search title" value={v.seoTitle ?? ''} maxLength={LIMITS.seoTitle} error={err.seoTitle} hint="Up to 70 characters. Leave empty to use the title." />
            <ContentField name="seoDescription" label="Search description" value={v.seoDescription ?? ''} rows={2} maxLength={LIMITS.seoDescription} error={err.seoDescription} hint="Up to 170 characters. Leave empty to use the summary." />
            <ContentField name="sort" label="Order in lists" type="number" inputMode="numeric" value={String(v.sort)} error={err.sort} hint="Lower numbers come first in the guides list, the menus and the footer. New pages get 1000." />
          </>
        )}
      </PartForm>

      {guide && (
        <>
          <h2 style={{ marginTop: 32 }}>FAQs</h2>
          <FaqEditor faqs={page.faqs} failure={failFor('faqs')} readOnly={readOnly} />
        </>
      )}

      {!readOnly && <DeleteArea page={page} />}
    </RequireSection>
  )
}

/** The slug: editable until the page is first published, then fixed so links keep working. */
function SlugField(props: { value: string; locked: boolean; fixedAddress: string | null; error?: string }) {
  const { value, locked, fixedAddress, error } = props
  const id = cpId('slug')
  const hint = locked
    ? 'Fixed since this page was first published, so links to it keep working.'
    : fixedAddress
      ? `The page is always at ${fixedAddress}; the slug only names it here. ${SLUG_HINT}`
      : `Part of the public address. ${SLUG_HINT} It is fixed once the page is published.`
  return (
    <div className={error ? 'field err' : 'field'}>
      <label htmlFor={id}>Slug</label>
      <input
        className="input"
        id={id}
        name="slug"
        defaultValue={value}
        disabled={locked}
        maxLength={LIMITS.slug}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-hint ${id}-err` : `${id}-hint`}
      />
      <FieldNotes id={id} hint={hint} error={error} />
    </div>
  )
}

/**
 * Deleting: only a page that was never published. A published page offers Unpublish instead (the
 * API refuses the delete with 409); an unpublished page that was published before stays a draft.
 */
function DeleteArea({ page }: { page: AdminPage }) {
  const busy = useNavigation().state !== 'idle'
  const p = page.page
  return (
    <>
      <h2 style={{ marginTop: 32 }}>Delete</h2>
      {canDelete(p) ? (
        <p>
          <Link className="btn btn-secondary" to={`${PAGES_HREF}/${p.id}/delete`}>
            Delete this draft…
          </Link>
        </p>
      ) : p.status === 'PUBLISHED' ? (
        <Form method="post" preventScrollReset>
          <p className="hint">A published page can&apos;t be deleted. Unpublish it to take it off the site; the text is kept as a draft.</p>
          <button className="btn btn-secondary" type="submit" name="intent" value="unpublish" disabled={busy}>
            Unpublish
          </button>
        </Form>
      ) : (
        <p className="hint">
          This page has been published before, so it can&apos;t be deleted: its address stays reserved. It stays a draft and is not on the site.
        </p>
      )}
    </>
  )
}

/**
 * One part of the page as its own form. After a save of this part, the inputs show the stored
 * values again (resetForm()). Other parts' saves and failed saves leave what is typed. Not done
 * with a `key`: remounting duplicated the page's forms in the DOM.
 */
function PartForm(props: {
  part: PagePart
  page: AdminPage
  failure?: Failed
  readOnly: boolean
  children: (errors: Record<string, string>, values: ReturnType<typeof storedBody>) => ReactNode
}) {
  const { part, page, failure, readOnly, children } = props
  const busy = useNavigation().state !== 'idle'
  const values = storedBody(page.page)
  const formRef = useRef<HTMLFormElement>(null)
  // Only this part's stored values: saving another part must not wipe what is typed here.
  const saved = partSnapshot(part, values)
  useEffect(() => {
    resetForm(formRef.current)
  }, [saved])
  return (
    <Form method="post" className="adm-form adm-wide" ref={formRef} preventScrollReset noValidate>
      <input type="hidden" name="intent" value="content" />
      <input type="hidden" name="part" value={part} />
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {children(failure?.fieldErrors ?? {}, values)}
        {!readOnly && (
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save this part'}
          </button>
        )}
      </fieldset>
    </Form>
  )
}

/**
 * The toast for a result. A refused publish only counts what is missing: the checklist above the
 * button already lists it, with links.
 */
function toastOf(result: Done | Failed) {
  if (result.ok) return success(result.message)
  const missing = result.reasons?.length ?? 0
  if (result.part === 'publish' && result.status === 422 && missing > 0) {
    return errorToast(`Can't publish yet: ${missing} ${missing === 1 ? 'thing is' : 'things are'} missing.`)
  }
  return errorToast(failureMessage(result, result.part === 'publish' ? [] : result.reasons))
}
