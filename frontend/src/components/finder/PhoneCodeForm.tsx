import { useEffect, useRef, useState, type FormEvent } from 'react'
import { track } from '../../track'
import { phoneLine, saveUnlock, sendEnquiry, type EnquiryContext } from '../site/enquiry'
import type { Received } from '../site/EnquiryForm'
import { ConsentField, Field, Honeypot, NameField, PhoneField, ProblemBox } from '../site/enquiry-fields'
import { describe, fieldProblems, topProblem, useConsentText, useHydrated, type Problem } from '../site/enquiry-form'
import { checkPhoneCode, sendPhoneCode } from './phone-code'

type Details = { name: string; phone: string; website: string }

const OFFLINE = 'We could not reach the server. Check your connection and try again, or call or WhatsApp us.'

/**
 * The College Finder's unlock form while phone codes are on (`finder.phoneOtp` in /site/config): name,
 * mobile and consent, then the code sent to that number. The enquiry is saved only once the code is right.
 */
export function PhoneCodeForm(props: { context: EnquiryContext; submitLabel: string; onReceived: (received: Received) => void }) {
  const [details, setDetails] = useState<Details | null>(null)
  const [codeSent, setCodeSent] = useState(false)
  /** When another code may be asked for (ms since 1970). */
  const [resendAt, setResendAt] = useState(0)

  if (details && codeSent) {
    return (
      <CodeStep
        {...props}
        details={details}
        resendAt={resendAt}
        onResent={setResendAt}
        onChangeNumber={() => setCodeSent(false)}
      />
    )
  }
  return (
    <DetailsStep
      before={details}
      onSent={(typed, nextAt) => {
        setDetails(typed)
        setResendAt(nextAt)
        setCodeSent(true)
        track('code_sent')
      }}
    />
  )
}

/** Step 1. `before`: what was typed, when the student comes back to change the number. */
function DetailsStep({ before, onSent }: { before: Details | null; onSent: (typed: Details, resendAt: number) => void }) {
  const consentText = useConsentText()
  const hydrated = useHydrated()
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!hydrated || sending || !consentText) return
    const form = new FormData(e.currentTarget)
    const text = (k: string) => String(form.get(k) ?? '')
    const typed = { name: text('name').trim(), phone: text('phone'), website: text('website') }
    setSending(true)
    const result = await sendPhoneCode({ ...typed, consent: form.get('consent') === 'on' })
    setSending(false)
    if (result.kind === 'ok') onSent(typed, Date.now() + Number(result.data.resendAfterSec) * 1000)
    else if (result.kind === 'invalid') setProblem(fieldProblems(result.message, result.fields, ['name', 'phone', 'consent']))
    else setProblem(topProblem(result.message ?? OFFLINE))
  }

  const errors = problem?.fields ?? {}
  return (
    <form style={{ color: 'var(--ink)', position: 'relative' }} noValidate onSubmit={submit}>
      <ProblemBox problem={problem} />
      <NameField error={errors.name} value={before?.name} />
      <PhoneField error={errors.phone} value={before?.phone} autoFocus={before !== null} />
      <Honeypot />
      <ConsentField text={consentText} error={errors.consent} checked={before !== null} />
      <button className="btn btn-primary btn-block" type="submit" style={{ marginTop: 16 }} disabled={!hydrated || sending || !consentText}>
        {sending ? 'Sending…' : 'Send code'}
      </button>
    </form>
  )
}

/** Step 2: the code, then the enquiry. */
function CodeStep(props: {
  context: EnquiryContext
  submitLabel: string
  onReceived: (received: Received) => void
  details: Details
  resendAt: number
  onResent: (resendAt: number) => void
  onChangeNumber: () => void
}) {
  const { context, submitLabel, onReceived, details, resendAt, onResent, onChangeNumber } = props
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState<'check' | 'resend' | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [note, setNote] = useState('')
  /** The number is confirmed but the enquiry is not saved yet (a lost connection): the next try skips the code. */
  const [proof, setProof] = useState<string | null>(null)
  const wait = useSecondsUntil(resendAt)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  /** Shows what went wrong and puts the student back at the code. */
  function fail(p: Problem) {
    setProblem(p)
    setNote('')
    input.current?.focus()
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const code = String(new FormData(e.currentTarget).get('code') ?? '')
    setBusy('check')
    await confirm(code)
    setBusy(null)
  }

  async function confirm(code: string) {
    let phoneProof = proof
    if (!phoneProof) {
      const checked = await checkPhoneCode({ phone: details.phone, code })
      if (checked.kind === 'invalid') return fail(fieldProblems(checked.message, checked.fields, ['code']))
      if (checked.kind === 'refused') return fail(topProblem(checked.message ?? OFFLINE))
      phoneProof = checked.data.phoneProof
      setProof(phoneProof)
    }
    const saved = await sendEnquiry(
      {
        name: details.name,
        phone: details.phone,
        consent: true, // ticked in step 1, where the API checked it
        source: 'FINDER_UNLOCK',
        pageUrl: window.location.pathname + window.location.search,
        context,
        website: details.website,
      },
      idempotencyKey,
      phoneProof,
    )
    if (saved.kind === 'ok') {
      saveUnlock(saved.data)
      return onReceived({ data: saved.data, name: details.name, phone: details.phone })
    }
    if (saved.kind === 'invalid') {
      setProof(null) // it ran out: a new code is needed
      return fail(fieldProblems(saved.message, saved.fields, []))
    }
    const again = saved.kind === 'rateLimited' ? 'Please wait a little and try again.' : 'Check your connection and try again.'
    fail(topProblem(`Your number is confirmed, but we could not open the list. ${again}`))
  }

  async function resend() {
    if (busy || wait > 0) return
    setBusy('resend')
    const result = await sendPhoneCode({ ...details, consent: true })
    setBusy(null)
    if (result.kind === 'ok') {
      setProof(null)
      setProblem(null)
      setNote('We sent a new code. Use the newest one.')
      if (input.current) input.current.value = ''
      input.current?.focus()
      onResent(Date.now() + Number(result.data.resendAfterSec) * 1000)
    } else if (result.kind === 'invalid') fail(fieldProblems(result.message, result.fields, []))
    else fail(topProblem(result.message ?? OFFLINE))
  }

  const error = problem?.fields.code
  return (
    <form style={{ color: 'var(--ink)' }} noValidate onSubmit={submit}>
      {/* A wrong code is said once, under the box; the box at the top is for everything else. */}
      {!error && <ProblemBox problem={problem} />}
      <p role="status" style={{ margin: '0 0 14px' }}>
        {note || 'We sent a 6-digit code by SMS to'} {!note && <b style={{ whiteSpace: 'nowrap' }}>{phoneLine(details.phone)}</b>}
      </p>
      <Field name="code" label="Code from the SMS" error={error}>
        <input
          className="input big"
          id="enq-code"
          name="code"
          ref={input}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={12}
          disabled={proof !== null}
          {...describe('code', error)}
        />
      </Field>
      {/* MSG91's default message, used until our own is registered (runbook 8.1). Remove this line then. */}
      <p className="code-from">
        The SMS comes from <b>CInfoS</b> and mentions "InfoT Portal". That is our SMS provider, and the code is for this page.
      </p>
      <button className="btn btn-primary btn-block" type="submit" disabled={busy !== null}>
        {busy === 'check' ? 'Checking…' : proof ? 'Try again' : submitLabel}
      </button>
      {!proof && (
        <div className="code-more">
          <button className="btn btn-secondary" type="button" onClick={resend} disabled={busy !== null || wait > 0}>
            {busy === 'resend' ? 'Sending…' : wait > 0 ? `Send again in ${wait} s` : 'Send the code again'}
          </button>
          <button className="btn btn-secondary" type="button" onClick={onChangeNumber} disabled={busy !== null}>
            Change number
          </button>
        </div>
      )}
    </form>
  )
}

/** Whole seconds left until a moment, counted down on screen; 0 once it has passed. */
function useSecondsUntil(at: number): number {
  const left = () => Math.max(0, Math.ceil((at - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(left)
  useEffect(() => {
    const tick = () => setSeconds(Math.max(0, Math.ceil((at - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [at])
  return seconds
}
