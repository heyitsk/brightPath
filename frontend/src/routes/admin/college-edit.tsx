import { useEffect, useRef } from 'react'
import { Form, Link, useNavigation, useRouteLoaderData } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import {
  CollegeStatusBadge,
  FaqEditor,
  MonthChecks,
  ReadinessPanel,
  SourcesPanel,
} from '../../components/admin/colleges/components'
import {
  KIND_LABEL,
  loadCollege,
  loadCountryOptions,
  loadSourceOptions,
  loadStateOptions,
  LOCATION_BASIS_LABEL,
} from '../../components/admin/colleges/data'
import { ABROAD_FIELDS, ABROAD_MORE_FIELDS, commonFields, INDIA_FIELDS, INTAKE } from '../../components/admin/colleges/fields'
import { FeeEditor, type FeeResult } from '../../components/admin/colleges/FeeEditor'
import {
  bodyOf,
  planFeeChanges,
  readFeeRows,
  sortFeeError,
  validateFeeRows,
  type FailedFee,
  type FeeRefusal,
} from '../../components/admin/colleges/fee-body'
import { ClosingRankEditor } from '../../components/admin/colleges/ClosingRankEditor'
import {
  checkDraft,
  createBody,
  loadBodyOptions,
  loadClosingRanks,
  patchBody,
  rankFieldErrors,
  readRankForm,
} from '../../components/admin/colleges/closing-ranks'
import { buildCollegeBody, readFaqs } from '../../components/admin/colleges/form-body'
import type { College, Purpose } from '../../components/admin/colleges/types'
import { FieldInput } from '../../components/admin/crud/fields'
import { initialValue } from '../../components/admin/crud/form-data'
import { SectionError } from '../../components/admin/crud/SectionError'
import type { ApiCall, FieldDef, Opt, Row } from '../../components/admin/crud/types'
import { showDate } from '../../components/admin/crud/util'
import { Facts } from '../../components/admin/neet/common'
import { canWrite } from '../../components/admin/sections'
import { failure as errorToast, failureMessage, success, useResultToast } from '../../components/admin/toast/toast'
import type { Route } from './+types/college-edit'
import type { clientLoader as layoutLoader } from './layout'
import { resetForm } from '../../components/shared/reset-form'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'Edit college | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

export async function clientLoader({ params, request }: Route.ClientLoaderArgs) {
  const college = await loadCollege(params.id)
  const india = college.kind === 'INDIA'
  // Closing ranks are for Indian colleges only (the API refuses a foreign one).
  const [places, sources, ranks, bodies] = await Promise.all([
    india ? loadStateOptions() : loadCountryOptions(),
    loadSourceOptions(),
    india ? loadClosingRanks(college.id) : null,
    india ? loadBodyOptions() : [],
  ])
  return { college, places, sources, ranks, bodies, saved: new URL(request.url).searchParams.get('saved') }
}

type RankIntent = 'rank-add' | 'rank-update' | 'rank-delete'
type Intent = 'save' | 'ready' | 'draft' | 'archive' | 'source-add' | 'source-update' | 'source-remove' | 'faqs' | 'fees' | RankIntent
/** `warnings` and `rankId`: closing ranks only (what to look at again, and which row it was). */
type Done = { ok: true; intent: Intent; message: string; warnings?: string[]; rankId?: string }
/** `duplicateId`: the existing closing-rank row a 409 points at (the editor highlights it). */
type Failed = ApiFailure & { intent: Intent; reasons?: string[]; fees?: FeeResult; rankId?: string; duplicateId?: string }

const DONE: Record<Intent, string> = {
  save: 'Changes saved.',
  ready: 'Marked ready. The college is live once its country is live (Indian colleges go live at once).',
  draft: 'Moved back to draft. It is no longer on the public site.',
  archive: 'Archived. It is no longer on the public site.',
  'source-add': 'Source linked.',
  'source-update': 'Source updated.',
  'source-remove': 'Source unlinked.',
  faqs: 'FAQs saved.',
  fees: 'Fees saved.',
  'rank-add': 'Closing rank added.',
  'rank-update': 'Closing rank saved.',
  'rank-delete': 'Closing rank deleted.',
}

const INTENTS = Object.keys(DONE) as Intent[]
const STATUS_INTENTS: Intent[] = ['ready', 'draft', 'archive']
const RANK_INTENTS: Intent[] = ['rank-add', 'rank-update', 'rank-delete']
const isRankIntent = (i: Intent): i is RankIntent => RANK_INTENTS.includes(i)

/**
 * The toast for a result. Fees: the fee editor's own summary (rows are marked in the table).
 * Mark ready: the API's sentence (what is missing is listed under the button).
 */
function toastOf(result: Done | Failed) {
  if ('ok' in result) return success(result.message)
  if (result.intent === 'fees') return errorToast(result.fees?.formError || failureMessage(result))
  if (result.intent === 'ready') return errorToast(result.formError)
  return errorToast(failureMessage(result))
}

/** The API's duplicate message names the existing row as "(row <id>)": keep the id, drop it from the words. */
const ROW_REF = /\s*\(row ([0-9a-f-]{36})\)/i
function splitDuplicate(message: string): { message: string; duplicateId?: string } {
  const match = ROW_REF.exec(message)
  return match ? { message: message.replace(ROW_REF, ''), duplicateId: match[1] } : { message }
}

/** Every button on the page names its intent, so a stale page never does the wrong thing. */
export async function clientAction({ params, request }: Route.ClientActionArgs): Promise<Done | Failed> {
  const form = await request.formData()
  const raw = String(form.get('intent') ?? '')
  const intent = INTENTS.find((i) => i === raw)
  if (!intent) return { intent: 'save', status: 0, formError: 'Unknown action.', fieldErrors: {} }
  const id = params.id
  const path = { id }
  const linkPath = { id, linkId: String(form.get('linkId') ?? '') }

  if (intent === 'fees') return saveFees(id, form)
  if (isRankIntent(intent)) return saveRank(id, intent, form)

  let call
  switch (intent) {
    case 'save': {
      const college = await loadCollege(id)
      const { body, fieldErrors } = buildCollegeBody(college, form)
      if (Object.keys(fieldErrors).length > 0) {
        return { intent, status: 0, formError: 'Please fix the highlighted fields.', fieldErrors }
      }
      if (Object.keys(body).length === 0) return { intent, status: 0, formError: 'Nothing was changed.', fieldErrors: {} }
      call = adminApi.PATCH('/admin/colleges/{id}', { params: { path }, body })
      break
    }
    case 'ready':
      call = adminApi.POST('/admin/colleges/{id}/ready', { params: { path } })
      break
    case 'draft':
      call = adminApi.POST('/admin/colleges/{id}/draft', { params: { path } })
      break
    case 'archive':
      call = adminApi.POST('/admin/colleges/{id}/archive', { params: { path } })
      break
    case 'source-add':
      call = adminApi.POST('/admin/colleges/{id}/sources', {
        params: { path },
        body: {
          sourceId: String(form.get('sourceId') ?? ''),
          purpose: String(form.get('purpose') ?? '') as Purpose,
          checkedAt: String(form.get('checkedAt') ?? ''),
        },
      })
      break
    case 'source-update':
      call = adminApi.PATCH('/admin/colleges/{id}/sources/{linkId}', {
        params: { path: linkPath },
        body: { purpose: String(form.get('purpose') ?? '') as Purpose, checkedAt: String(form.get('checkedAt') ?? '') },
      })
      break
    case 'source-remove':
      call = adminApi.DELETE('/admin/colleges/{id}/sources/{linkId}', { params: { path: linkPath } })
      break
    case 'faqs':
      call = adminApi.PUT('/admin/colleges/{id}/faqs', { params: { path }, body: { items: readFaqs(form) } })
      break
  }

  const result = await safeCall(call)
  if (result.response.ok) return { ok: true, intent, message: DONE[intent] }
  const failure = handleApiError(result)
  // Mark ready: one message per missing detail; keep every one (fieldErrors keeps one per field).
  const fields = (result.error as { error?: { fields?: { message: string }[] } } | undefined)?.error?.fields
  return { ...failure, intent, reasons: fields?.map((f) => f.message) }
}

const errorFields = (error: unknown) => (error as { error?: { fields?: { path: string; message: string }[] } } | undefined)?.error?.fields

/**
 * One "Save fees" click: a PUT per new or changed year, then a DELETE per removed year, one at a time
 * so each result belongs to one row. Compared with a fresh copy of the college, not the page.
 * Keeps going after a failure; rows that failed come back to the editor with their errors.
 */
async function saveFees(id: string | undefined, form: FormData): Promise<Done | Failed> {
  const at = Date.now()
  const fail = (formError: string, fees: Pick<FeeResult, 'failed' | 'refusals'>): Failed => ({ intent: 'fees', status: 422, formError: '', fieldErrors: {}, fees: { ...fees, formError, at } })
  const rows = readFeeRows(form)
  const checks = validateFeeRows(rows)
  if (checks.some((e) => Object.keys(e).length > 0)) {
    // Nothing sent: give every row back as typed, with its problems.
    return fail('Please fix the highlighted fee rows. Nothing was saved.', {
      failed: rows.map((r, i) => ({ ...r, errors: checks[i] })),
      refusals: [],
    })
  }

  const college = await loadCollege(id)
  const { puts, deletes } = planFeeChanges(rows, college.fees)
  if (puts.length + deletes.length === 0) return fail('Nothing was changed.', { failed: [], refusals: [] })

  const failed: FailedFee[] = []
  const refusals: FeeRefusal[] = []
  const path = (i: number) => ({ id: college.id, year: Number(rows[i].year) })

  for (const i of [...puts, ...deletes]) {
    const removing = rows[i].removed
    const result = await safeCall(
      removing
        ? adminApi.DELETE('/admin/colleges/{id}/fees/{year}', { params: { path: path(i) } })
        : adminApi.PUT('/admin/colleges/{id}/fees/{year}', { params: { path: path(i) }, body: bodyOf(rows[i]) }),
    )
    if (result.response.ok) continue
    // Someone else already deleted that year: the goal is met.
    if (removing && result.response.status === 404) continue
    const failure = handleApiError(result)
    if (result.response.status === 422) {
      const sorted = sortFeeError(failure.formError, errorFields(result.error))
      if ('refusal' in sorted) {
        refusals.push({ year: path(i).year, removing, ...sorted.refusal })
        failed.push({ ...rows[i], errors: {}, refused: true })
      } else failed.push({ ...rows[i], errors: sorted.errors })
    } else failed.push({ ...rows[i], errors: { row: failure.formError } })
  }

  const total = puts.length + deletes.length
  if (failed.length === 0) return { ok: true, intent: 'fees', message: DONE.fees }
  const done = total - failed.length
  const formError =
    done === 0
      ? failed.length === 1
        ? 'The fee change was not saved. See the highlighted row.'
        : 'None of the fee changes were saved. See the highlighted rows.'
      : `Saved ${done} of ${total} fee changes. The rest were not saved; see the highlighted rows.`
  return fail(formError, { failed, refusals })
}

/**
 * One closing-rank action. Add and edit are checked in the browser first; edit compares with a fresh
 * copy of the rows (not the page) and sends only what changed. 409 (a duplicate) shows the API's words.
 */
async function saveRank(collegeId: string | undefined, intent: RankIntent, form: FormData): Promise<Done | Failed> {
  if (!collegeId) throw new Response('Not found.', { status: 404 })
  const rankId = String(form.get('rankId') ?? '') || undefined
  const fail = (formError: string, fieldErrors: Record<string, string> = {}, status = 0): Failed => ({ intent, rankId, status, formError, fieldErrors })

  let call: ApiCall
  if (intent === 'rank-delete') {
    if (!rankId) return fail('Unknown row.')
    call = adminApi.DELETE('/admin/closing-ranks/{id}', { params: { path: { id: rankId } } })
  } else {
    const draft = readRankForm(form)
    const errors = checkDraft(draft)
    if (Object.keys(errors).length > 0) return fail('Please fix the highlighted fields. Nothing was saved.', errors)
    if (intent === 'rank-add') {
      call = adminApi.POST('/admin/colleges/{id}/closing-ranks', { params: { path: { id: collegeId } }, body: createBody(draft) })
    } else {
      const row = rankId ? (await loadClosingRanks(collegeId)).items.find((r) => r.id === rankId) : undefined
      if (!row) return fail('This row was deleted by someone else. It is no longer in the table.')
      const body = patchBody(draft, row)
      if (Object.keys(body).length === 0) return fail('Nothing was changed.')
      call = adminApi.PATCH('/admin/closing-ranks/{id}', { params: { path: { id: row.id } }, body })
    }
  }

  const result = await safeCall(call)
  // Deleting a row someone else already deleted: the goal is met.
  if (result.response.ok || (intent === 'rank-delete' && result.response.status === 404)) {
    const data = (result as { data?: { closingRank?: { id: string }; warnings?: string[] } }).data
    return { ok: true, intent, message: DONE[intent], warnings: data?.warnings, rankId: data?.closingRank?.id ?? rankId }
  }
  const failure = handleApiError(result)
  const { message, duplicateId } = failure.status === 409 ? splitDuplicate(failure.formError) : { message: failure.formError }
  return { ...failure, formError: message, intent, rankId, duplicateId, fieldErrors: rankFieldErrors(failure.fieldErrors) }
}

const SAVED: Record<string, string> = { created: 'College created as a draft. Fill in the details below.' }

export default function CollegeEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { college, places, sources, ranks, bodies, saved } = loaderData
  const role = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')?.user.role
  const done = actionData && 'ok' in actionData ? actionData : null
  const failed = actionData && !('ok' in actionData) ? actionData : null
  const failFor = (...intents: Intent[]) => (failed && intents.includes(failed.intent) ? failed : undefined)
  useResultToast(actionData, actionData && toastOf(actionData))
  // Arriving from "New college" (?saved=created): once per visit.
  useResultToast(saved, saved && SAVED[saved] ? success(SAVED[saved]) : null)

  // After Mark ready / Move back to draft / Archive, bring the top of the page content into view so
  // the new status badge shows (the result itself is a toast). The content, not the window: on phones the
  // admin menu sits above it. Waits for the college to reload so the badge is already up to date;
  // once per result.
  const idle = useNavigation().state === 'idle'
  const scrolledFor = useRef<Done | null>(null)
  useEffect(() => {
    if (!idle || !done || !STATUS_INTENTS.includes(done.intent) || scrolledFor.current === done) return
    scrolledFor.current = done
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('main')?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }, [idle, done])

  return (
    <>
      <p>
        <Link to="/admin/colleges">← Colleges</Link>
      </p>
      <h1 style={{ marginTop: 0 }}>{college.name}</h1>

      <Facts
        rows={[
          ['Status', <CollegeStatusBadge key="s" status={college.status} />],
          ['Kind', KIND_LABEL[college.kind]],
          ['Public address', `/colleges/${college.slug}`],
          ['Marked ready', showDate(college.readyAt)],
          ['City confirmed by', college.locationBasis ? LOCATION_BASIS_LABEL[college.locationBasis] : '-'],
          ['From bulk upload', college.importBatchId ? 'Yes' : 'No'],
          ['Last changed', showDate(college.updatedAt)],
        ]}
      />
      <p className="hint">Kind and public address are fixed after creation.</p>

      <h2>Ready check</h2>
      <ReadinessPanel college={college} />
      <StatusActions college={college} failure={failFor('ready', 'draft', 'archive')} />

      <h2>Details</h2>
      <DetailsForm college={college} places={places} failure={failFor('save', 'ready')} />

      <h2>Fees, year by year</h2>
      <FeeEditor
        college={college}
        sources={sources}
        result={failFor('fees')?.fees}
      />

      {ranks && (
        <>
          <h2 style={{ marginTop: 32 }}>Closing ranks</h2>
          <ClosingRankEditor
            ranks={ranks}
            bodies={bodies}
            sources={sources}
            done={done && isRankIntent(done.intent) ? { ...done, intent: done.intent } : undefined}
            failure={failed && isRankIntent(failed.intent) ? { ...failed, intent: failed.intent } : undefined}
            readOnly={!role || !canWrite(role, '/admin/colleges')}
          />
        </>
      )}

      <h2>Sources</h2>
      <SourcesPanel college={college} sources={sources} failure={failFor('source-add', 'source-update', 'source-remove')} />

      <h2>FAQs</h2>
      <FaqEditor faqs={college.faqs} failure={failFor('faqs')} />
    </>
  )
}

function StatusActions({ college, failure }: { college: College; failure?: Failed }) {
  const busy = useNavigation().state !== 'idle'
  const { status } = college
  return (
    <Form method="post">
      {failure?.reasons && failure.reasons.length > 0 && (
        <ul className="err-msg" style={{ margin: '0 0 16px', paddingLeft: 20 }}>
          {failure.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      <div className="adm-actions">
        {status === 'DRAFT' && (
          <button className="btn btn-primary" type="submit" name="intent" value="ready" disabled={busy}>
            Mark ready
          </button>
        )}
        {status !== 'DRAFT' && (
          <button className="btn btn-secondary" type="submit" name="intent" value="draft" disabled={busy}>
            Move back to draft
          </button>
        )}
        {status !== 'ARCHIVED' && (
          <button className="btn btn-secondary" type="submit" name="intent" value="archive" disabled={busy}>
            Archive
          </button>
        )}
        {status === 'DRAFT' && (
          <Link className="btn btn-secondary" to={`/admin/colleges/${college.id}/delete`}>
            Delete…
          </Link>
        )}
      </div>
      {status !== 'DRAFT' && <p className="hint">Only drafts can be deleted. A college that has been live is archived instead.</p>}
    </Form>
  )
}

function DetailsForm(props: { college: College; places: Opt[]; failure?: Failed }) {
  const { college, places, failure } = props
  const busy = useNavigation().state !== 'idle'
  const row = college as unknown as Row
  const errors = failure?.fieldErrors ?? {}
  const fields = [...commonFields(college.kind), ...(college.kind === 'INDIA' ? INDIA_FIELDS : [...ABROAD_FIELDS, ...ABROAD_MORE_FIELDS])]
  // The saved values. When they change (a successful save), put them back in the inputs with
  // resetForm(), which also gets the dropdowns right (a plain reset() did not). Status
  // actions and failed saves leave this unchanged, so anything still being typed is kept.
  // Not done with a `key` on the form: remounting duplicated it in the DOM.
  const saved = JSON.stringify([fields.map((f) => initialValue(f, row)), college.abroad?.intakeMonths ?? []])
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    resetForm(formRef.current)
  }, [saved])
  const input = (f: FieldDef) => (
    <FieldInput
      key={f.name}
      f={f}
      value={initialValue(f, row)}
      error={errors[f.name]}
      options={f.lookup ? places : f.options}
    />
  )
  return (
    <Form method="post" className="adm-form" ref={formRef}>
      <input type="hidden" name="intent" value="save" />
      <p className="hint">
        Fields marked <strong>*</strong> are required. Only what you change is saved.
      </p>
      {commonFields(college.kind).map(input)}
      {college.kind === 'INDIA' ? (
        <>
          <h3>India details</h3>
          {INDIA_FIELDS.map(input)}
        </>
      ) : (
        <>
          <h3>Abroad details</h3>
          {ABROAD_FIELDS.map(input)}
          <MonthChecks
            name={INTAKE}
            value={(college.abroad?.intakeMonths ?? []).map(Number)}
            error={errors[INTAKE]}
          />
          {ABROAD_MORE_FIELDS.map(input)}
        </>
      )}
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save changes'}
      </button>
    </Form>
  )
}
