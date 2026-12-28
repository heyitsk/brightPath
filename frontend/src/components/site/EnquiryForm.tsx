import { useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { isLive, type NavItem } from '../../data/navigation'
import { Icon } from '../Icon'
import { MenuLink } from './MenuLink'
import { useDisclaimer, useSiteConfig } from './config'
import { saveUnlock, sendEnquiry, type EnquiryContext, type EnquiryReceived, type EnquirySource } from './enquiry'
import { MissingDisclaimer } from './MissingDisclaimer'

/** Fields with an input on this form; a problem with any other part of the body shows at the top. */
const FIELDS = ['name', 'phone', 'city', 'consent'] as const
type Field = (typeof FIELDS)[number]

const PRIVACY: NavItem = { label: 'Privacy policy', href: '/privacy', published: isLive('/privacy') }

/** Off-screen, not display:none, so bots that skip hidden inputs still fill it. */
const HONEYPOT_STYLE: CSSProperties = { position: 'absolute', left: -10000, width: 1, height: 1, overflow: 'hidden' }

/** For useSyncExternalStore: "has React taken over the page" never changes after it has. */
const noSubscribe = () => () => {}

type Problem = { top: string; extra: string[]; fields: Partial<Record<Field, string>> }
/** A stored enquiry, with the name and number as typed. */
export type Received = { data: EnquiryReceived; name: string; phone: string }

/**
 * The enquiry form (POST /enquiries, sent from the browser): name, mobile, city and consent. Shared by
 * "Talk to a counsellor" and the College Finder's unlock form; one per page, because the field ids are fixed.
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
  const consent = useDisclaimer('ENQUIRY_CONSENT')
  // The consent text names the brand; until it is decided, "us" reads naturally in its place.
  const brand = useSiteConfig().brand.name ?? 'us'
  const consentText = consent && consent.replaceAll('{brandName}', brand)
  // One key per form shown, sent with every retry of it, so a double-click stores one enquiry.
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  // Until React runs, a click would make the browser send the form itself, as a GET that puts the
  // name and number in the address. The button stays disabled until then (Enter is blocked too).
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false)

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
      saveUnlock(result.data.unlockToken, result.data.unlockExpiresAt)
      setProblem(null)
      onReceived({ data: result.data, name: values.name.trim(), phone: values.phone })
    } else if (result.kind === 'invalid') {
      const fields: Problem['fields'] = {}
      const extra: string[] = []
      for (const [path, message] of Object.entries(result.fields)) {
        if ((FIELDS as readonly string[]).includes(path)) fields[path as Field] = message
        else extra.push(message)
      }
      setProblem({ top: result.message, extra, fields })
    } else if (result.kind === 'rateLimited') {
      setProblem({ top: 'Please wait a little and try again.', extra: [], fields: {} })
    } else {
      setProblem({
        top: 'Your request could not be sent. Check your connection and try again, or call or WhatsApp us.',
        extra: [],
        fields: {},
      })
    }
  }

  const errors = problem?.fields ?? {}
  const field = (name: Field, label: string, input: ReactNode) => (
    <div className={errors[name] ? 'field err' : 'field'}>
      <label htmlFor={`enq-${name}`}>{label}</label>
      {input}
      <FieldError name={name} message={errors[name]} />
    </div>
  )
  const describe = (name: Field) =>
    errors[name] ? { 'aria-invalid': true as const, 'aria-describedby': `enq-${name}-err` } : {}

  return (
    <form className={className} style={{ color: 'var(--ink)', position: 'relative' }} noValidate onSubmit={submit}>
      {heading}
      {problem && (
        <div role="alert" style={{ marginBottom: 14 }}>
          <p className="err-msg">
            <Icon name="alert" size={18} />
            <span>{problem.top}</span>
          </p>
          {problem.extra.map((m) => (
            <p key={m} className="err-msg" style={{ marginTop: 6 }}>
              <span>{m}</span>
            </p>
          ))}
        </div>
      )}
      {field(
        'name',
        'Your name',
        <input className="input" id="enq-name" name="name" autoComplete="name" {...describe('name')} />,
      )}
      {field(
        'phone',
        'Mobile number',
        <div style={{ display: 'flex', gap: 8 }}>
          <span
            className="input"
            aria-hidden="true"
            style={{
              width: 72,
              flex: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--paper-2)',
            }}
          >
            +91
          </span>
          <input
            className="input"
            id="enq-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="10-digit number"
            {...describe('phone')}
          />
        </div>,
      )}
      {field(
        'city',
        'City',
        <input className="input" id="enq-city" name="city" autoComplete="address-level2" {...describe('city')} />,
      )}
      {/* Honeypot: people never see or reach it; bots fill it in. Sent as it is. */}
      <div style={HONEYPOT_STYLE} aria-hidden="true">
        <label htmlFor="enq-website">Website</label>
        <input id="enq-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      {consentText ? (
        <div className={errors.consent ? 'field err' : 'field'} style={{ marginBottom: 0 }}>
          <label className="check">
            <input type="checkbox" name="consent" {...describe('consent')} />
            <span>
              {consentText} <MenuLink item={PRIVACY} />
            </span>
          </label>
          <FieldError name="consent" message={errors.consent} />
        </div>
      ) : (
        <MissingDisclaimer name="ENQUIRY_CONSENT" />
      )}
      <button className="btn btn-primary btn-block" type="submit" style={{ marginTop: 16 }} disabled={!hydrated || sending || !consentText}>
        {sending ? 'Sending…' : submitLabel}
      </button>
    </form>
  )
}

function FieldError({ name, message }: { name: Field; message?: string }) {
  if (!message) return null
  return (
    <p className="err-msg" id={`enq-${name}-err`}>
      <Icon name="alert" size={18} />
      <span>{message}</span>
    </p>
  )
}
