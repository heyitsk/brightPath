import { useEffect, useRef, type ReactNode } from 'react'
import { Form, Link, useNavigation, useRouteLoaderData } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../api/errors'
import { MonthChecks } from '../../components/admin/colleges/components'
import { loadSourceOptions } from '../../components/admin/colleges/data'
import { CostRows, ListEditor, RuleRows } from '../../components/admin/countries/components'
import {
  CONTENT_SECTIONS,
  diffContent,
  LIMITS,
  readSection,
  sectionOf,
  sectionSnapshot,
  splitContentErrors,
  storedBody,
  type ContentSection,
  type CountryPage,
} from '../../components/admin/countries/content-body'
import { FieldInput } from '../../components/admin/crud/fields'
import { cpId, fieldsOf } from '../../components/admin/page-editor/body'
import { ContentField, StatusBadge } from '../../components/admin/page-editor/fields'
import { PublishPanel } from '../../components/admin/page-editor/PublishPanel'
import { SourceRows } from '../../components/admin/page-editor/rows'
import { buildBody, initialValue } from '../../components/admin/crud/form-data'
import { RequireSection } from '../../components/admin/crud/RequireSection'
import { loadOrThrow, loadRecord } from '../../components/admin/crud/runtime'
import { SectionError } from '../../components/admin/crud/SectionError'
import { countries } from '../../components/admin/crud/sections/countries'
import { showDate, today } from '../../components/admin/crud/util'
import { FaqEditor } from '../../components/admin/faqs/FaqEditor'
import { saveFaqs } from '../../components/admin/faqs/faq-body'
import { Facts } from '../../components/admin/neet/common'
import { failure as errorToast, failureMessage, success, useResultToast } from '../../components/admin/toast/toast'
import { canWrite } from '../../components/admin/sections'
import type { Route } from './+types/country-edit'
import type { clientLoader as layoutLoader } from './layout'
import { resetForm } from '../../components/shared/reset-form'

export { SectionError as ErrorBoundary }
export const handle = { admin: true }
export const meta: Route.MetaFunction = () => [
  { title: 'Edit country | Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

const HREF = '/admin/countries'

function loadPage(id: string) {
  return loadOrThrow<CountryPage>(adminApi.GET('/admin/countries/{id}/content', { params: { path: { id } } }))
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const [row, page, sources] = await Promise.all([loadRecord(countries, params.id), loadPage(params.id), loadSourceOptions()])
  return { row, page, sources }
}

/** Which form a result came from: field errors show in that form; the message is a toast. */
type Part = 'details' | ContentSection | 'publish' | 'faqs'
type Done = { ok: true; part: Part; message: string; at: number }
type Failed = ApiFailure & { ok: false; part: Part; reasons?: string[]; at: number }

const SAVED: Record<ContentSection, string> = {
  text: 'Page text saved.',
  facts: 'Facts and costs saved.',
  sources: 'Sources saved.',
  meta: 'Authors, image and SEO saved.',
}

/** Every button names its intent; content forms also name their section, so only that part is sent. */
export async function clientAction({ params, request }: Route.ClientActionArgs): Promise<Done | Failed> {
  const at = Date.now()
  const id = params.id
  const path = { id }
  const form = await request.formData()
  const intent = String(form.get('intent') ?? '')
  const ok = (part: Part, message: string): Done => ({ ok: true, part, message, at })
  const fail = (part: Part, formError: string, fieldErrors: Record<string, string> = {}, extra: Partial<Failed> = {}): Failed => ({
    ok: false,
    status: 0,
    formError,
    fieldErrors,
    part,
    at,
    ...extra,
  })

  if (intent === 'details') {
    const row = await loadRecord(countries, id)
    const body = buildBody(countries.fields, form, row)
    if (Object.keys(body).length === 0) return fail('details', 'Nothing was changed.')
    const result = await safeCall(countries.api.update(id, body))
    if (result.response.ok) return ok('details', 'Country details saved.')
    const failure = handleApiError(result)
    return { ...failure, ok: false, part: 'details', at }
  }

  if (intent === 'publish' || intent === 'unpublish') {
    const result = await safeCall(
      intent === 'publish'
        ? adminApi.POST('/admin/countries/{id}/content/publish', { params: { path } })
        : adminApi.POST('/admin/countries/{id}/content/unpublish', { params: { path } }),
    )
    if (result.response.ok) {
      return ok(
        'publish',
        intent === 'publish'
          ? 'Published. Visitors see the page once the country is Live.'
          : 'Unpublished. The page is a draft again and is no longer on the site.',
      )
    }
    const failure = handleApiError(result)
    // Publish refused: one plain message per missing detail.
    return { ...failure, ok: false, part: 'publish', at, reasons: fieldsOf(result.error).map((f) => f.message) }
  }

  if (intent === 'faqs') {
    const result = await safeCall(saveFaqs('COUNTRY', id, form))
    if (result.response.ok) return ok('faqs', 'FAQs saved.')
    return { ...handleApiError(result), ok: false, part: 'faqs', at }
  }

  if (intent === 'content') {
    const section = CONTENT_SECTIONS.find((s) => s === form.get('section'))
    if (!section) return fail('text', 'Unknown section.')
    const inputs = new Set([...form.keys()])
    const read = readSection(section, form)
    if (Object.keys(read.fieldErrors).length > 0) {
      return fail(section, 'Please fix the highlighted fields. Nothing was saved.', read.fieldErrors)
    }
    // Compared with a fresh copy, not the page: someone else may have saved in the meantime.
    const stored = await loadPage(id)
    const change = diffContent(read.body, stored.content)
    if (!change) return fail(section, 'Nothing was changed.')

    const result = await safeCall(adminApi.PUT('/admin/countries/{id}/content', { params: { path }, body: change.body }))
    if (result.response.ok) return ok(section, SAVED[section])

    const failure = handleApiError(result)
    const { byField, rest } = splitContentErrors(failure.fieldErrors, section, inputs)
    // Problems with no input in this form, and the reason a published page refuses, go in the toast.
    const published = stored.content.status === 'PUBLISHED' && failure.status === 422
    const reasons = published
      ? [...rest, 'This page is published, so it cannot be saved with a required detail missing. Unpublish it first if you need to.']
      : rest
    return { ...failure, ok: false, fieldErrors: byField, part: section, at, reasons }
  }

  return fail('details', 'Unknown action.')
}

export default function CountryEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { row, page, sources } = loaderData
  const role = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')?.user.role
  const readOnly = !role || !canWrite(role, HREF)
  const failed = actionData && !actionData.ok ? actionData : undefined
  const failFor = (part: Part) => (failed?.part === part ? failed : undefined)
  useResultToast(actionData, actionData && toastOf(actionData))
  const { content } = page
  const name = String(row.name)

  return (
    <RequireSection href={HREF}>
      <p>
        <Link to={HREF}>← Countries</Link>
      </p>
      <h1 style={{ marginTop: 0 }}>{name}</h1>
      <Facts
        rows={[
          ['Country page', <StatusBadge key="s" status={content.status} />],
          ['Country', page.country.status === 'LIVE' ? 'Live' : 'Coming soon'],
          ['Public address', `/mbbs-abroad/${page.country.slug}`],
          ['Published', showDate(content.publishedAt)],
          ['Page last changed', showDate(content.updatedAt)],
        ]}
      />
      {readOnly && <p className="hint">Your role can see this page but not change it.</p>}

      <h2>Ready to publish</h2>
      <PublishPanel
        status={content.status}
        missing={page.missing}
        anchorOf={(field) => (sectionOf(field) ? cpId(field === 'typicalFeeRange' ? 'typicalFeeMinInr' : field.split('.')[0]) : undefined)}
        notLiveNote={
          page.country.status === 'LIVE'
            ? undefined
            : `${page.country.name} is Coming soon, so the page stays off the site even when published. It shows once the country is set to Live under Country details.`
        }
        previewHref={`/mbbs-abroad/${page.country.slug}`}
        readOnly={readOnly}
      />

      <h2 style={{ marginTop: 32 }}>Country details</h2>
      <DetailsForm row={row} failure={failFor('details')} readOnly={readOnly} />

      <h2 style={{ marginTop: 32 }}>Page text</h2>
      <ContentForm section="text" page={page} failure={failFor('text')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <ContentField name="intro" label="Introduction" value={v.intro ?? ''} rows={8} markdown maxLength={LIMITS.intro} error={err.intro} hint="The opening of the page." />
            <ListEditor name="whyStudy" legend="Why students choose it" hint="One short line each." itemLabel="reason" saved={v.whyStudy} max={LIMITS.whyStudy} errors={err} />
            <ContentField
              name="recognitionExplainer"
              label="Recognition: the paragraph above the rules"
              value={v.recognitionExplainer ?? ''}
              rows={6}
              markdown
              maxLength={LIMITS.recognitionExplainer}
              error={err.recognitionExplainer}
            />
            <RuleRows saved={v.recognitionRules} errors={err} />
            <ListEditor name="admissionSteps" legend="Who can apply" hint="One line each, in order." itemLabel="line" saved={v.admissionSteps} max={LIMITS.admissionSteps} errors={err} />
            <ListEditor name="cautions" legend="What to be careful about" hint="One line each." itemLabel="caution" saved={v.cautions} max={LIMITS.cautions} errors={err} />
          </>
        )}
      </ContentForm>

      <h2 style={{ marginTop: 32 }}>Facts and costs</h2>
      <ContentForm section="facts" page={page} failure={failFor('facts')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <ContentField name="typicalFeeMinInr" label="Typical whole-course fee, from (₹)" value={v.typicalFeeMinInr == null ? '' : String(v.typicalFeeMinInr)} inputMode="numeric" error={err.typicalFeeMinInr} hint="Whole rupees. Shown in the page's header." />
            <ContentField name="typicalFeeMaxInr" label="Typical whole-course fee, to (₹)" value={v.typicalFeeMaxInr == null ? '' : String(v.typicalFeeMaxInr)} inputMode="numeric" error={err.typicalFeeMaxInr} />
            <ContentField name="courseLengthMonths" label="Course length (months)" value={v.courseLengthMonths == null ? '' : String(v.courseLengthMonths)} inputMode="numeric" error={err.courseLengthMonths} hint="12 to 120. NMC 2021 rules ask for at least 54 months of study." />
            <ContentField name="teachingLanguage" label="Teaching language" value={v.teachingLanguage ?? ''} maxLength={LIMITS.short} error={err.teachingLanguage} />
            <div id="cp-intakeMonths">
              <MonthChecks name="intakeMonths" value={v.intakeMonths.map(Number)} error={err.intakeMonths} />
            </div>
            <ContentField name="winterLow" label="Winter low" value={v.winterLow ?? ''} maxLength={LIMITS.short} error={err.winterLow} hint='For example "-15 °C in January".' />
            <ContentField name="currency" label="Local currency" value={v.currency ?? ''} maxLength={3} error={err.currency} hint="3-letter code, e.g. RUB. The page shows today's rate from the exchange-rates page." />
            <CostRows saved={page.content.costRows} errors={err} />
            <ContentField name="costNote" label="Note under the cost table" value={v.costNote ?? ''} rows={3} markdown maxLength={LIMITS.costNote} error={err.costNote} />
          </>
        )}
      </ContentForm>

      <h2 style={{ marginTop: 32 }}>Sources and checks</h2>
      <ContentForm section="sources" page={page} failure={failFor('sources')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <SourceRows saved={page.content.sources} options={sources} errors={err} max={LIMITS.sources} />
            <ContentField name="lastCheckedAt" label="Whole page last checked on" type="date" max={today()} value={v.lastCheckedAt ?? ''} error={err.lastCheckedAt} hint="When the whole page was last checked against its sources. Not in the future." />
          </>
        )}
      </ContentForm>

      <h2 style={{ marginTop: 32 }}>Authors, image and SEO</h2>
      <ContentForm section="meta" page={page} failure={failFor('meta')} readOnly={readOnly}>
        {(err, v) => (
          <>
            <ContentField name="writtenBy" label="Written by" value={v.writtenBy ?? ''} maxLength={LIMITS.short} error={err.writtenBy} />
            <ContentField name="reviewedBy" label="Reviewed by" value={v.reviewedBy ?? ''} maxLength={LIMITS.short} error={err.reviewedBy} />
            <ContentField name="heroImageUrl" label="Header image address" type="url" value={v.heroImageUrl ?? ''} maxLength={LIMITS.heroImageUrl} error={err.heroImageUrl} hint="A full https:// address. Leave empty for no image." />
            <ContentField name="heroImageHint" label="Header image description" value={v.heroImageHint ?? ''} maxLength={LIMITS.heroImageHint} error={err.heroImageHint} hint="What the image shows, for people who can't see it." />
            <ContentField name="seoTitle" label="Search title" value={v.seoTitle ?? ''} maxLength={LIMITS.seoTitle} error={err.seoTitle} hint="Up to 70 characters. Leave empty to use the built-in title." />
            <ContentField name="seoDescription" label="Search description" value={v.seoDescription ?? ''} rows={2} maxLength={LIMITS.seoDescription} error={err.seoDescription} hint="Up to 170 characters." />
          </>
        )}
      </ContentForm>

      <h2 style={{ marginTop: 32 }}>FAQs</h2>
      <FaqEditor faqs={page.faqs} failure={failFor('faqs')} readOnly={readOnly} />
    </RequireSection>
  )
}

/**
 * One part of the page content as its own form. After a save of this part, the inputs show the
 * stored values again (resetForm(), dropdowns included). Other parts' saves and failed
 * saves leave what is typed. Not done with a `key`: remounting duplicated the page's forms in the DOM.
 */
function ContentForm(props: {
  section: ContentSection
  page: CountryPage
  failure?: Failed
  readOnly: boolean
  children: (errors: Record<string, string>, values: ReturnType<typeof storedBody>) => ReactNode
}) {
  const { section, page, failure, readOnly, children } = props
  const busy = useNavigation().state !== 'idle'
  const values = storedBody(page.content)
  const formRef = useRef<HTMLFormElement>(null)
  // Only this part's stored values: saving another part must not wipe what is typed here.
  const saved = sectionSnapshot(section, values)
  useEffect(() => {
    resetForm(formRef.current)
  }, [saved])
  return (
    <Form method="post" className="adm-form adm-wide" ref={formRef} preventScrollReset noValidate>
      <input type="hidden" name="intent" value="content" />
      <input type="hidden" name="section" value={section} />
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

/** The country record itself (name, status, slug…), as on the generic edit page, saved in place. */
function DetailsForm(props: { row: Awaited<ReturnType<typeof clientLoader>>['row']; failure?: Failed; readOnly: boolean }) {
  const { row, failure, readOnly } = props
  const busy = useNavigation().state !== 'idle'
  const saved = JSON.stringify(countries.fields.map((f) => initialValue(f, row)))
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    resetForm(formRef.current)
  }, [saved])
  return (
    <Form method="post" className="adm-form" ref={formRef} preventScrollReset>
      <input type="hidden" name="intent" value="details" />
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <p className="hint">
          Fields marked <strong>*</strong> are required. Only what you change is saved.
        </p>
        {countries.fields.map((f) => (
          <FieldInput key={f.name} f={f} value={initialValue(f, row)} error={failure?.fieldErrors[f.name]} options={f.options} locked={Boolean(f.fixedOnEdit)} />
        ))}
        {!readOnly && (
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save details'}
          </button>
        )}
      </fieldset>
      {countries.noDeleteNote && <p className="hint">{countries.noDeleteNote}</p>}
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
