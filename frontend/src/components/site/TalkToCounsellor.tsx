import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { CALLBACK_FORM_LIVE } from '../../features'
import { Icon } from '../Icon'
import { formatDateTimeIndia } from '../shared/format'
import { telHref, useSiteConfig, whatsappHref } from './config'
import { phoneLine, type EnquiryContext, type EnquirySource } from './enquiry'
import { EnquiryForm, type Received } from './EnquiryForm'

/**
 * "Talk to a counsellor" band with the call-back form (POST /enquiries, sent from the browser).
 * Shared by the home, college and rank predictor pages. `source` says which page it is on and
 * `context` what the student was looking at, so the counsellor does not have to ask again.
 * With CALLBACK_FORM_LIVE off in features.ts only the text, Call and WhatsApp buttons show.
 */
export function TalkToCounsellor({ source, context }: { source: EnquirySource; context?: EnquiryContext }) {
  const config = useSiteConfig()
  const { phone, whatsapp, callbackHours } = config.contact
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
  callbackHours: string | null
  chat: string | undefined
}) {
  const { source, context, callbackHours, chat } = props
  const [received, setReceived] = useState<Received | null>(null)
  if (received) return <ReceivedCard received={received} callbackHours={callbackHours} chat={chat} />
  return (
    <EnquiryForm
      source={source}
      context={context}
      className="visa security"
      heading={
        <div className="visa-head">
          <h3>Request a call back</h3>
        </div>
      }
      submitLabel="Request a call back"
      onReceived={setReceived}
    />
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
