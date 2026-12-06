import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { isLive, type NavItem } from '../../data/navigation'
import { CALLBACK_FORM_LIVE } from '../../features'
import { Icon } from '../Icon'
import { formatDateTimeIndia } from '../shared/format'
import { MenuLink } from './MenuLink'
import { telHref, useDisclaimer, useSiteConfig, whatsappHref } from './config'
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
type Received = { data: EnquiryReceived; name: string; phone: string }

/** "98765 43210" for a 10-digit number as typed; anything else is shown as the student typed it. */
function phoneLine(typed: string): string {
  const digits = typed.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
  return digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : typed.trim()
}

/**
 * "Talk to a counsellor" band with the call-back form (POST /enquiries, sent from the browser).
 * Shared by the home, college and rank predictor pages. `source` says which page it is on and
 * `context` what the student was looking at, so the counsellor does not have to ask again.
 * With CALLBACK_FORM_LIVE off in features.ts only the text, Call and WhatsApp buttons show.
 */
export function TalkToCounsellor({ source, context }: { source: EnquirySource; context?: EnquiryContext }) {
  const config = useSiteConfig()
  const { phone, whatsapp, callbackHours } = config.contact
  const consent = useDisclaimer('ENQUIRY_CONSENT')
  // The consent text names the brand; until it is decided, "us" reads naturally in its place.
  const brand = config.brand.name ?? 'us'
  const chat = whatsappHref(whatsapp ?? phone)

  return (
    <section id="talk" className="section band-cover rosette" style={{ '--rose-img': 'var(--rose-navy)' } as CSSProperties}>
      <div className={CALLBACK_FORM_LIVE ? 'wrap split' : 'wrap'}>
        <div>
          <h2>Talk to a counsellor</h2>
          <p style={{ color: 'var(--cover-muted)', marginTop: 12 }}>
            {CALLBACK_FORM_LIVE
              ? "Leave your number and a counsellor calls you back. If you've used the tools, they'll already have your score, rank and shortlist, so you won't have to repeat yourself."
              : 'Call or WhatsApp us and a counsellor will go through your score, rank and college options with you.'}
          </p>
          {(phone || whatsapp) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 20 }}>
              {phone && (
                <a className="btn btn-light" href={telHref(phone)}>
                  <Icon name="phone" /> Call {phone}
                </a>
              )}
              <a className="btn btn-light" href={chat}>
                <Icon name="chat" /> WhatsApp us
              </a>
            </div>
          )}
          <p className="small" style={{ color: 'var(--cover-muted)', marginTop: 16 }}>
            {callbackHours ? `Open ${callbackHours}. ` : ''}We never share your number with colleges or agents.
          </p>
        </div>
        {CALLBACK_FORM_LIVE && (
          <CallbackForm
            source={source}
            context={context}
            consentText={consent && consent.replaceAll('{brandName}', brand)}
            callbackHours={callbackHours}
            chat={chat}
          />
        )}
      </div>
    </section>
  )
}

function CallbackForm(props: {
  source: EnquirySource
  context?: EnquiryContext
  consentText: string | null
  callbackHours: string | null
  chat: string | undefined
}) {
  const { source, context, consentText, callbackHours, chat } = props
  // One key per form shown, sent with every retry of it, so a double-click stores one enquiry.
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [received, setReceived] = useState<Received | null>(null)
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
      setReceived({ data: result.data, name: values.name.trim(), phone: values.phone })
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

  if (received) return <ReceivedCard received={received} callbackHours={callbackHours} chat={chat} />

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
    <form className="visa security" style={{ color: 'var(--ink)', position: 'relative' }} noValidate onSubmit={submit}>
      <div className="visa-head">
        <h3>Request a call back</h3>
      </div>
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
        {sending ? 'Sending…' : 'Request a call back'}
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

/** The same "received" answer for a new enquiry (201) and one we already had (200). */
function ReceivedCard(props: { received: Received; callbackHours: string | null; chat: string | undefined }) {
  const { received, callbackHours, chat } = props
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return (
    <div className="visa security" role="status" tabIndex={-1} ref={ref} style={{ color: 'var(--ink)', textAlign: 'left' }}>
      <span className="stamp green stamp-press" style={{ margin: '4px 0 16px' }}>
        Received<span className="d">{formatDateTimeIndia(received.data.receivedAt)}</span>
      </span>
      <h3 style={{ fontSize: '1.375rem' }}>
        Thanks{received.name ? `, ${received.name}` : ''}. A counsellor will call you on {phoneLine(received.phone)}.
      </h3>
      <p className="muted" style={{ marginTop: 10 }}>
        {callbackHours ? `Open ${callbackHours}. Outside those hours, expect a call the next morning. ` : ''}
        You don't need to fill this form again.
      </p>
      {chat && (
        <>
          <hr className="perf" style={{ margin: '16px 0' }} />
          <p style={{ fontWeight: 650, marginBottom: 10 }}>Can't wait?</p>
          <a className="btn btn-secondary btn-block" href={chat}>
            <Icon name="chat" /> WhatsApp us now
          </a>
        </>
      )}
    </div>
  )
}
