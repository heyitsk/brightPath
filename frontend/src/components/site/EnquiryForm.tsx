import { useState, type FormEvent, type ReactNode } from 'react'
import { saveUnlock, sendEnquiry, type EnquiryContext, type EnquiryReceived, type EnquirySource } from './enquiry'
import { ConsentField, Field, Honeypot, NameField, PhoneField, ProblemBox } from './enquiry-fields'
import { describe, fieldProblems, topProblem, useConsentText, useHydrated, type Problem } from './enquiry-form'

/** Fields with an input on this form; a problem with any other part of the body shows at the top. */
const FIELDS = ['name', 'phone', 'city', 'consent']

/** A stored enquiry, with the name and number as typed. */
export type Received = { data: EnquiryReceived; name: string; phone: string }

/**
 * The enquiry form (POST /enquiries, sent from the browser): name, mobile, city and consent. Shared by
 * "Talk to a counsellor" and the College Finder's unlock form while phone codes are off (see PhoneCodeForm);
 * one per page, because the field ids are fixed.
 * It keeps the Finder's unlock token, then hands the answer to `onReceived`.
 */
export function EnquiryForm(props: {
  source: EnquirySource
  context?: EnquiryContext
  submitLabel: string
  className?: string
  heading?: ReactNode
  onReceived: (received: Received) => void
}) {
  const { source, context, submitLabel, className, heading, onReceived } = props
  const consentText = useConsentText()
  // One key per form shown, sent with every retry of it, so a double-click stores one enquiry.
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const hydrated = useHydrated()

  // The inputs are uncontrolled and read when the form is sent, so anything typed before React
  // took over the page is kept (a controlled input would have sent its empty state).
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!hydrated || sending || !consentText) return
    const form = new FormData(e.currentTarget)
    const text = (k: string) => String(form.get(k) ?? '')
    const values = { name: text('name'), phone: text('phone') }
    setSending(true)
    const result = await sendEnquiry(
      {
        name: values.name,
        phone: values.phone,
        city: text('city'),
        consent: form.get('consent') === 'on',
        source,
        pageUrl: window.location.pathname + window.location.search,
        ...(context ? { context } : {}),
        website: text('website'),
      },
      idempotencyKey,
    )
    setSending(false)
    if (result.kind === 'ok') {
      saveUnlock(result.data)
      setProblem(null)
      onReceived({ data: result.data, name: values.name.trim(), phone: values.phone })
    } else if (result.kind === 'invalid') setProblem(fieldProblems(result.message, result.fields, FIELDS))
    else if (result.kind === 'rateLimited') setProblem(topProblem('Please wait a little and try again.'))
    else setProblem(topProblem('Your request could not be sent. Check your connection and try again, or call or WhatsApp us.'))
  }

  const errors = problem?.fields ?? {}
  return (
    <form className={className} style={{ color: 'var(--ink)', position: 'relative' }} noValidate onSubmit={submit}>
      {heading}
      <ProblemBox problem={problem} />
      <NameField error={errors.name} />
      <PhoneField error={errors.phone} />
      <Field name="city" label="City" error={errors.city}>
        <input className="input" id="enq-city" name="city" autoComplete="address-level2" {...describe('city', errors.city)} />
      </Field>
      <Honeypot />
      <ConsentField text={consentText} error={errors.consent} />
      <button className="btn btn-primary btn-block" type="submit" style={{ marginTop: 16 }} disabled={!hydrated || sending || !consentText}>
        {sending ? 'Sending…' : submitLabel}
      </button>
    </form>
  )
}
