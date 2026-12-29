import { useEffect, useRef, type ReactNode } from 'react'
import { Form, Link, useNavigation, useRouteLoaderData } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import { FieldInput } from '../../components/admin/crud/fields'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { loadOrThrow } from '../../components/admin/crud/runtime'
import { SectionError } from '../../components/admin/crud/SectionError'
import { DeliveryBadges, EnquiryStatusBadge, EnquiryTags } from '../../components/admin/enquiries/components'
import {
  assigneeChoices,
  isStatus,
  loadAssignableStaff,
  n,
  NOBODY,
  SOURCE_LABEL,
  STATUS_LABEL,
  STATUS_OPTIONS,
} from '../../components/admin/enquiries/data'
import type { Enquiry, EnquiryPatch } from '../../components/admin/enquiries/types'
import { Facts } from '../../components/admin/neet/common'
import { ENQUIRIES_HREF } from '../../components/admin/sections'
import { failure as errorToast, failureMessage, NOTHING_CHANGED, success, useResultToast } from '../../components/admin/toast/toast'
import { categoryLabel } from '../../components/rank/labels'
import { formatDateTimeIndia, formatInr } from '../../components/shared/format'
import { telHref, whatsappHref } from '../../components/site/config'
import type { clientLoader as layoutLoader } from './layout'
import type { Route } from './+types/enquiry'
import { resetForm } from '../../components/shared/reset-form'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'Enquiry | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

const NOTE_MAX = 2000

async function loadEnquiry(id: string | undefined): Promise<Enquiry> {
  if (!id) throw new Response('Not found.', { status: 404 })
  const data = await loadOrThrow<{ enquiry: Enquiry }>(adminApi.GET('/admin/enquiries/{id}', { params: { path: { id } } }))
  return data.enquiry
}

/** Opening this page is written to the audit log by the API (enquiry.view). */
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const [enquiry, staff] = await Promise.all([loadEnquiry(params.id), loadAssignableStaff()])
  return { enquiry, staff }
}

type Intent = 'update' | 'note'
type Done = { ok: true; intent: Intent; message: string }
type Failed = ApiFailure & { intent: Intent }

/** Every button names its intent, so a stale page never does the wrong thing. */
export async function clientAction({ params, request }: Route.ClientActionArgs): Promise<Done | Failed> {
  const form = await request.formData()
  const intent = form.get('intent')
  const path = { id: params.id }

  if (intent === 'update') {
    // Compared with a fresh copy, not the page, so another counsellor's change is not undone.
    const current = await loadEnquiry(params.id)
    const body: EnquiryPatch = {}
    const status = form.get('status')
    if (isStatus(status) && status !== current.status) body.status = status
    if (form.has('assignedToId')) {
      const id = String(form.get('assignedToId')) || null
      if (id !== (current.assignedTo?.id ?? null)) body.assignedToId = id
    }
    if (Object.keys(body).length === 0) return { intent, status: 0, formError: NOTHING_CHANGED, fieldErrors: {} }
    const result = await safeCall(adminApi.PATCH('/admin/enquiries/{id}', { params: { path }, body }))
    if (result.response.ok) return { ok: true, intent, message: 'Saved.' }
    return { ...handleApiError(result), intent }
  }

  if (intent === 'note') {
    const text = String(form.get('body') ?? '').trim()
    if (!text) return { intent, status: 0, formError: 'Write the note first.', fieldErrors: { body: 'Write the note first.' } }
    const result = await safeCall(adminApi.POST('/admin/enquiries/{id}/notes', { params: { path }, body: { body: text } }))
    if (result.response.ok) return { ok: true, intent, message: 'Note added.' }
    return { ...handleApiError(result), intent }
  }

  return { intent: 'update', status: 0, formError: 'Unknown action.', fieldErrors: {} }
}

export default function EnquiryPage(props: Route.ComponentProps) {
  return (
    <RequireSection href={ENQUIRIES_HREF}>
      <EnquiryDetail {...props} />
    </RequireSection>
  )
}

function EnquiryDetail({ loaderData, actionData }: Route.ComponentProps) {
  const { enquiry: e, staff } = loaderData
  const user = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')?.user
  const done = actionData && 'ok' in actionData ? actionData : null
  const failed = actionData && !('ok' in actionData) ? actionData : null
  // A note's own problem shows under the box; everything else is a toast.
  const noteFieldError = failed?.intent === 'note' ? failed.fieldErrors.body : undefined
  useResultToast(
    actionData,
    done ? success(done.message) : failed && (noteFieldError ? null : errorToast(failureMessage(failed))),
  )

  const anonymised = e.anonymisedAt !== null
  const me = user ? { id: user.id, name: user.name } : { id: '', name: 'Me' }
  const people = assigneeChoices({ staff, me, current: e.assignedTo })

  return (
    <>
      <p>
        <Link to={ENQUIRIES_HREF}>← Enquiries</Link>
      </p>
      <h1 style={{ marginTop: 0 }}>
        {e.name}
        <EnquiryTags isRepeat={e.isRepeat} anonymised={anonymised} />
      </h1>
      <p style={{ marginTop: 8 }}>
        <EnquiryStatusBadge status={e.status} /> Received {formatDateTimeIndia(e.receivedAt)}
      </p>

      {e.phone && (
        <div className="adm-actions" style={{ margin: '16px 0' }}>
          <a className="btn btn-secondary" href={telHref(e.phone)}>
            Call {phoneShown(e.phone)}
          </a>
          <a
            className="btn btn-secondary"
            href={whatsappHref(e.phone)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`WhatsApp ${phoneShown(e.phone)} (opens in a new tab)`}
          >
            WhatsApp ↗
          </a>
        </div>
      )}

      <Facts rows={factRows(e)} />

      <h2>Working this enquiry</h2>
      <WorkForm enquiry={e} people={people} />

      <h2>Notes</h2>
      {anonymised ? (
        <p className="hint">This enquiry is anonymised, so notes can't be added.</p>
      ) : (
        <NoteForm count={e.notes.length} error={noteFieldError} />
      )}
      {e.notes.length === 0 ? (
        <p>No notes yet.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0 0' }}>
          {e.notes.map((note) => (
            <li key={note.id} className="callout" style={{ margin: '0 0 12px' }}>
              <p className="hint" style={{ margin: '0 0 6px' }}>
                {note.author?.name ?? 'A deleted staff account'}, {formatDateTimeIndia(note.createdAt)}
              </p>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{note.body}</p>
            </li>
          ))}
        </ul>
      )}

      <h2>Sent to</h2>
      {e.deliveries.length === 0 ? (
        <p>Nothing yet.</p>
      ) : (
        <ul style={{ paddingLeft: 20 }}>
          {e.deliveries.map((d) => (
            <li key={d.id}>
              <DeliveryBadges deliveries={[d]} />
              {d.sentAt ? ` ${formatDateTimeIndia(d.sentAt)},` : ''} {n(d.attempts)}{' '}
              {n(d.attempts) === 1 ? 'attempt' : 'attempts'}
              {d.lastError && <span className="hint" style={{ display: 'block', margin: 0 }}>{d.lastError}</span>}
            </li>
          ))}
        </ul>
      )}

      {e.samePhone.length > 0 && (
        <>
          <h2>Other enquiries from this number</h2>
          <ul style={{ paddingLeft: 20 }}>
            {e.samePhone.map((s) => (
              <li key={s.id}>
                <Link to={`${ENQUIRIES_HREF}/${s.id}`}>{formatDateTimeIndia(s.receivedAt)}</Link> ·{' '}
                {SOURCE_LABEL[s.source]} · {STATUS_LABEL[s.status]}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

/** "+91 98765 43210" from the stored "+919876543210"; anything else as it is. */
function phoneShown(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164)
  return m ? `+91 ${m[1]} ${m[2]}` : e164
}

/** What the student told us and was looking at. Parts that are missing are left out. */
function factRows(e: Enquiry): [string, ReactNode][] {
  const c = e.context
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : typeof v === 'number' ? String(v) : null)
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const rows: [string, ReactNode | null][] = [
    ['Number confirmed', e.phoneVerifiedAt && `By SMS code, ${formatDateTimeIndia(e.phoneVerifiedAt)}`],
    ['City', e.city],
    ['From', SOURCE_LABEL[e.source]],
    ['Page', e.pageUrl],
    ['Message', e.message && <span key="m" style={{ whiteSpace: 'pre-wrap' }}>{e.message}</span>],
    ['Score and rank', e.rankSummary],
    ['Score', text(c.score)],
    ['Category', text(c.category) && categoryLabel(String(c.category))],
    ['PwD', c.pwd === true ? 'Yes' : null],
    ['Rank note', text(c.rankNote)],
    ['Budget (whole course)', text(c.budgetInr) && formatInr(Number(c.budgetInr))],
    ['Home state', text(c.homeStateSlug)],
    ['Studying in', text(c.studyPreference)],
    ['Countries', list(c.countrySlugs).join(', ') || null],
    [
      'Colleges',
      list(c.collegeSlugs).length > 0 && (
        <span key="c">
          {list(c.collegeSlugs).map((slug, i) => (
            <span key={slug}>
              {i > 0 && ', '}
              <a href={`/colleges/${slug}`} target="_blank" rel="noopener noreferrer" aria-label={`${slug} (opens in a new tab)`}>
                {slug} ↗
              </a>
            </span>
          ))}
        </span>
      ),
    ],
    ['Searched for', text(c.searchText)],
    ['Consent', `Agreed ${formatDateTimeIndia(e.consent.at)} (text version ${n(e.consent.textVersion)})`],
  ]
  return rows.filter((r): r is [string, ReactNode] => r[1] !== null && r[1] !== false && r[1] !== '')
}

function WorkForm({ enquiry, people }: { enquiry: Enquiry; people: { value: string; label: string }[] }) {
  const busy = useNavigation().state !== 'idle'
  const status = enquiry.status
  const assignee = enquiry.assignedTo?.id ?? ''
  // When the saved values change, show them: resetForm() also sets the dropdowns (a plain reset()
  // brought back the first status, so the next Save undid the change). Not a `key`: remounting left stale DOM.
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    resetForm(formRef.current)
  }, [status, assignee])
  return (
    <Form method="post" className="adm-form" ref={formRef}>
      <FieldInput f={{ name: 'status', label: 'Status', kind: 'select', required: true }} value={status} options={STATUS_OPTIONS} />
      <FieldInput
        f={{
          name: 'assignedToId',
          label: 'Assigned to',
          kind: 'select',
          emptyLabel: NOBODY,
          hint: 'Only to show who is handling it: every counsellor sees every enquiry.',
        }}
        value={assignee}
        options={people}
      />
      <div className="adm-actions">
        <button className="btn btn-primary" type="submit" name="intent" value="update" disabled={busy}>
          Save
        </button>
      </div>
    </Form>
  )
}

function NoteForm({ count, error }: { count: number; error?: string }) {
  const busy = useNavigation().state !== 'idle'
  // A new note was added (the list grew): empty the box. A refused note keeps the text.
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    resetForm(formRef.current)
  }, [count])
  return (
    <Form method="post" className="adm-form" ref={formRef}>
      <FieldInput
        f={{
          name: 'body',
          label: 'Add a note',
          kind: 'textarea',
          maxLength: NOTE_MAX,
          hint: `Notes cannot be edited or deleted. Up to ${NOTE_MAX.toLocaleString('en-IN')} characters.`,
        }}
        value=""
        error={error}
      />
      <div className="adm-actions">
        <button className="btn btn-secondary" type="submit" name="intent" value="note" disabled={busy}>
          Add note
        </button>
      </div>
    </Form>
  )
}
