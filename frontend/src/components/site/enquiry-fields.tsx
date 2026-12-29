import { type CSSProperties, type ReactNode } from 'react'
import { isLive, type NavItem } from '../../data/navigation'
import { Icon } from '../Icon'
import { describe, type Problem } from './enquiry-form'
import { MenuLink } from './MenuLink'
import { MissingDisclaimer } from './MissingDisclaimer'

// The parts shared by the enquiry form and the College Finder's form with a phone code.
// The ids are fixed, so only one of the two is on a page.

export function ProblemBox({ problem }: { problem: Problem | null }) {
  if (!problem) return null
  return (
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
  )
}

export function Field({ name, label, error, children }: { name: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className={error ? 'field err' : 'field'}>
      <label htmlFor={`enq-${name}`}>{label}</label>
      {children}
      <FieldError name={name} message={error} />
    </div>
  )
}

export function FieldError({ name, message }: { name: string; message?: string }) {
  if (!message) return null
  return (
    <p className="err-msg" id={`enq-${name}-err`}>
      <Icon name="alert" size={18} />
      <span>{message}</span>
    </p>
  )
}

export function NameField({ error, value }: { error?: string; value?: string }) {
  return (
    <Field name="name" label="Your name" error={error}>
      <input className="input" id="enq-name" name="name" autoComplete="name" defaultValue={value} {...describe('name', error)} />
    </Field>
  )
}

const PREFIX_STYLE: CSSProperties = {
  width: 72,
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--paper-2)',
}

export function PhoneField({ error, value, autoFocus }: { error?: string; value?: string; autoFocus?: boolean }) {
  return (
    <Field name="phone" label="Mobile number" error={error}>
      <div style={{ display: 'flex', gap: 8 }}>
        <span className="input" aria-hidden="true" style={PREFIX_STYLE}>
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
          defaultValue={value}
          autoFocus={autoFocus}
          {...describe('phone', error)}
        />
      </div>
    </Field>
  )
}

/** Off-screen, not display:none, so bots that skip hidden inputs still fill it. */
const HONEYPOT_STYLE: CSSProperties = { position: 'absolute', left: -10000, width: 1, height: 1, overflow: 'hidden' }

/** People never see or reach it; bots fill it in. Sent as it is. */
export function Honeypot() {
  return (
    <div style={HONEYPOT_STYLE} aria-hidden="true">
      <label htmlFor="enq-website">Website</label>
      <input id="enq-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
    </div>
  )
}

const PRIVACY: NavItem = { label: 'Privacy policy', href: '/privacy', published: isLive('/privacy') }

export function ConsentField({ text, error, checked }: { text: string | null; error?: string; checked?: boolean }) {
  if (!text) return <MissingDisclaimer name="ENQUIRY_CONSENT" />
  return (
    <div className={error ? 'field err' : 'field'} style={{ marginBottom: 0 }}>
      <label className="check">
        <input type="checkbox" name="consent" defaultChecked={checked} {...describe('consent', error)} />
        <span>
          {text} <MenuLink item={PRIVACY} />
        </span>
      </label>
      <FieldError name="consent" message={error} />
    </div>
  )
}
