import { useEffect, useRef, type ReactNode } from 'react'
import { Form, Link, useNavigation, useRouteLoaderData } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import { loadSourceOptions } from '../../components/admin/colleges/data'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { loadOrThrow } from '../../components/admin/crud/runtime'
import { SectionError } from '../../components/admin/crud/SectionError'
import { showDate, today } from '../../components/admin/crud/util'
import { FaqEditor } from '../../components/admin/faqs/FaqEditor'
import { saveFaqs } from '../../components/admin/faqs/faq-body'
import { Facts } from '../../components/admin/neet/common'
import { cpId, fieldsOf } from '../../components/admin/page-editor/body'
import { ContentField, FieldNotes, StatusBadge } from '../../components/admin/page-editor/fields'
import { PublishPanel } from '../../components/admin/page-editor/PublishPanel'
import { SourceRows } from '../../components/admin/page-editor/rows'
import { canWrite } from '../../components/admin/sections'
import {
  anchorName,
  diffPage,
  LIMITS,
  PAGE_PARTS,
  partOf,
  partSnapshot,
  readPart,
  splitPageErrors,
  storedBody,
  type PagePart,
  type StatePage,
} from '../../components/admin/states/page-body'
import { StepRows } from '../../components/admin/states/StepRows'
import { failure as errorToast, failureMessage, success, useResultToast } from '../../components/admin/toast/toast'
import { resetForm } from '../../components/shared/reset-form'
import type { Route } from './+types/state-page'
import type { clientLoader as layoutLoader } from './layout'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'State counselling page | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

const HREF = '/admin/states'

type CounsellingBody = { id: string; name: string; code: string }

function loadPage(id: string) {
  return loadOrThrow<StatePage>(adminApi.GET('/admin/states/{id}/counselling', { params: { path: { id } } }))
}

/** Only this state's own STATE body may run its counselling (the API refuses any other). */
async function loadBodies(stateId: string): Promise<CounsellingBody[]> {
  const data = await loadOrThrow<{ items: { id: string; name: string; code: string; level: string; state: { id: string } | null }[] }>(
    adminApi.GET('/admin/counselling-bodies'),
  )
  return data.items
    .filter((b) => b.level === 'STATE' && b.state?.id === stateId)
    .map(({ id, name, code }) => ({ id, name, code }))
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const [page, sources, bodies] = await Promise.all([loadPage(params.id), loadSourceOptions(), loadBodies(params.id)])
  return { page, sources, bodies }
}

/** Which form a result came from: field errors show in that form; the message is a toast. */
type Part = PagePart | 'publish' | 'faqs'
type Done = { ok: true; part: Part; message: string; at: number }
type Failed = ApiFailure & { ok: false; part: Part; reasons?: string[]; at: number }

const SAVED: Record<PagePart, string> = {
  body: 'Who runs it and the rules saved.',
  steps: 'Steps saved.',
  sources: 'Sources saved.',
  meta: 'Search title and description saved.',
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
        ? adminApi.POST('/admin/states/{id}/counselling/publish', { params: { path } })
        : adminApi.POST('/admin/states/{id}/counselling/unpublish', { params: { path } }),
    )
    if (result.response.ok) {
      return ok(
        'publish',
        intent === 'publish'
          ? 'Published. Visitors see the page once the state is Live.'
          : 'Unpublished. The page is a draft again and is no longer on the site.',
      )
    }
    const failure = handleApiError(result)
    // Publish refused: one plain message per missing detail.
    return { ...failure, ok: false, part: 'publish', at, reasons: fieldsOf(result.error).map((f) => f.message) }
  }

  if (intent === 'faqs') {
    const result = await safeCall(saveFaqs('STATE', id, form))
    if (result.response.ok) return ok('faqs', 'FAQs saved.')
    return { ...handleApiError(result), ok: false, part: 'faqs', at }
  }

  if (intent === 'content') {
    const part = PAGE_PARTS.find((p) => p === form.get('part'))
    if (!part) return fail('body', 'Unknown part of the page.')
    const inputs = new Set([...form.keys()])
    const read = readPart(part, form)
    if (Object.keys(read.fieldErrors).length > 0) {
      return fail(part, 'Please fix the highlighted fields. Nothing was saved.', read.fieldErrors)
    }
    // Compared with a fresh copy, not the page: someone else may have saved in the meantime.
    const stored = await loadPage(id)
    const change = diffPage(read.body, stored.counselling)
    if (!change) return fail(part, 'Nothing was changed.')

    const result = await safeCall(adminApi.PUT('/admin/states/{id}/counselling', { params: { path }, body: change.body }))
    if (result.response.ok) return ok(part, SAVED[part])

    const failure = handleApiError(result)
    const { byField, rest } = splitPageErrors(failure.fieldErrors, part, inputs)
    // Problems with no input in this form, and the reason a published page refuses, go in the toast.
    const published = stored.counselling.status === 'PUBLISHED' && failure.status === 422
    const reasons = published
      ? [...rest, 'This page is published, so it cannot be saved with a required detail missing. Unpublish it first if you need to.']
      : rest
    return { ...failure, ok: false, fieldErrors: byField, part, at, reasons }
  }

  return fail('body', 'Unknown action.')
}

export default function StatePageEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { page, sources, bodies } = loaderData
  const role = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')?.user.role
  const readOnly = !role || !canWrite(role, HREF)
  const failed = actionData && !actionData.ok ? actionData : undefined
  const failFor = (part: Part) => (failed?.part === part ? failed : undefined)
  useResultToast(actionData, actionData && toastOf(actionData))
  const { state, counselling } = page
  const publicHref = `/neet-counselling/${state.slug}`

  return (
    <RequireSection href={HREF}>
      <p>
        <Link to={HREF}>← States</Link>
      </p>
      <h1 style={{ marginTop: 0 }}>{state.name}: counselling page</h1>
      <Facts
        rows={[
          ['Counselling page', <StatusBadge key="s" status={counselling.status} />],
          ['State', state.isLive ? 'Live' : 'Not live'],
          ['Public address', publicHref],
          ['Published', showDate(counselling.publishedAt)],
          ['Page last changed', showDate(counselling.updatedAt)],
        ]}
      />
      {readOnly && <p className="hint">Your role can see this page but not change it.</p>}

      <h2>Ready to publish</h2>
      <PublishPanel
        status={counselling.status}
        missing={page.missing}
        anchorOf={(field) => (partOf(field) ? cpId(anchorName(field)) : undefined)}
        notLiveNote={
          state.isLive
            ? undefined
            : `${state.name} is not Live, so the page stays off the site even when published. It shows once the state is set to Live.`
        }
        previewHref={publicHref}
        readOnly={readOnly}
      />

      <h2 style={{ marginTop: 32 }}>Who runs it, seats and who can apply</h2>
      <PartForm part="body" page={page} failure={failFor('body')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <BodySelect value={v.counsellingBodyId ?? ''} saved={counselling.counsellingBody} bodies={bodies} stateName={state.name} error={err.counsellingBodyId} readOnly={readOnly} />
            <ContentField name="seatsRule" label="Which seats this counselling fills" value={v.seatsRule ?? ''} rows={5} markdown maxLength={LIMITS.seatsRule} error={err.seatsRule} />
            <ContentField name="whoCanApply" label="Who can apply" value={v.whoCanApply ?? ''} rows={5} markdown maxLength={LIMITS.whoCanApply} error={err.whoCanApply} hint="Domicile and other rules." />
          </>
        )}
      </PartForm>

      <h2 style={{ marginTop: 32 }}>Steps</h2>
      <PartForm part="steps" page={page} failure={failFor('steps')} readOnly={readOnly}>
        {(err, v) => <StepRows saved={v.steps} errors={err} />}
      </PartForm>

      <h2 style={{ marginTop: 32 }}>Sources and checks</h2>
      <PartForm part="sources" page={page} failure={failFor('sources')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <SourceRows saved={counselling.sources} options={sources} errors={err} max={LIMITS.sources} />
            <ContentField name="lastCheckedAt" label="Whole page last checked on" type="date" max={today()} value={v.lastCheckedAt ?? ''} error={err.lastCheckedAt} hint="When the whole page was last checked against its sources. Not in the future." />
          </>
        )}
      </PartForm>

      <h2 style={{ marginTop: 32 }}>Search title and description</h2>
      <PartForm part="meta" page={page} failure={failFor('meta')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <ContentField name="seoTitle" label="Search title" value={v.seoTitle ?? ''} maxLength={LIMITS.seoTitle} error={err.seoTitle} hint="Up to 70 characters. Leave empty to use the built-in title." />
            <ContentField name="seoDescription" label="Search description" value={v.seoDescription ?? ''} rows={2} maxLength={LIMITS.seoDescription} error={err.seoDescription} hint="Up to 170 characters." />
          </>
        )}
      </PartForm>

      <h2 style={{ marginTop: 32 }}>FAQs</h2>
      <FaqEditor faqs={page.faqs} failure={failFor('faqs')} readOnly={readOnly} />
    </RequireSection>
  )
}

/**
 * The counselling body: only this state's own STATE body. With none set up yet, says where to add
 * one. Uncontrolled; `data-reset-to` lets resetForm() put the stored choice back after a save.
 */
function BodySelect(props: {
  value: string
  saved: StatePage['counselling']['counsellingBody']
  bodies: CounsellingBody[]
  stateName: string
  error?: string
  readOnly: boolean
}) {
  const { value, saved, bodies, stateName, error, readOnly } = props
  const id = cpId('counsellingBodyId')
  // A stored body that is no longer in the list (renamed, moved) is still shown as chosen.
  const options = saved && !bodies.some((b) => b.id === saved.id) ? [...bodies, saved] : bodies
  const hint =
    options.length === 0 ? (
      <>
        No counselling body is set up for {stateName} yet.{' '}
        {readOnly ? 'An editor can add one under Counselling bodies.' : <Link to="/admin/counselling-bodies/new">Add one under Counselling bodies</Link>}
        {readOnly ? '' : ', with level State and this state, then come back.'}
      </>
    ) : (
      'Only the counselling bodies of this state are listed. The page shows its name and official website.'
    )
  return (
    <div className={error ? 'field err' : 'field'}>
      <label htmlFor={id}>Who runs the counselling</label>
      <select
        className="select"
        id={id}
        name="counsellingBodyId"
        defaultValue={value}
        data-reset-to={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-hint ${id}-err` : `${id}-hint`}
      >
        <option value="">Not chosen yet</option>
        {options.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name} ({b.code})
          </option>
        ))}
      </select>
      <FieldNotes id={id} hint={hint} error={error} />
    </div>
  )
}

/**
 * One part of the page as its own form. After a save of this part, the inputs show the stored
 * values again (resetForm(), dropdowns included). Other parts' saves and failed saves leave what is
 * typed. Not done with a `key`: remounting duplicated the page's forms in the DOM.
 */
function PartForm(props: {
  part: PagePart
  page: StatePage
  failure?: Failed
  readOnly: boolean
  children: (errors: Record<string, string>, values: ReturnType<typeof storedBody>) => ReactNode
}) {
  const { part, page, failure, readOnly, children } = props
  const busy = useNavigation().state !== 'idle'
  const values = storedBody(page.counselling)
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
