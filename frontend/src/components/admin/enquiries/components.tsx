import { Link } from 'react-router'
import { CHANNEL_LABEL, DELIVERY_LABEL, STATUS_LABEL } from './data'
import type { ChannelName, DeliveryStatus, EnquiryChannel, EnquiryStatus, PhoneOtpState } from './types'

const CHANNEL_NAME: Record<ChannelName, string> = { GOOGLE_SHEET: 'The Google Sheet', EMAIL: 'Email' }
const ALERT_EMAILS_SETTING = 'enquiry.alertEmails'

export function EnquiryStatusBadge({ status }: { status: EnquiryStatus }) {
  const cls =
    status === 'NEW'
      ? 'adm-badge on'
      : status === 'CLOSED_WON'
        ? 'adm-badge pub'
        : status === 'SPAM' || status === 'CLOSED_LOST'
          ? 'adm-badge off'
          : 'adm-badge'
  return <span className={cls}>{STATUS_LABEL[status]}</span>
}

/** Small "Repeat" / "Anonymised" tags next to a name. */
export function EnquiryTags({ isRepeat, anonymised }: { isRepeat: boolean; anonymised: boolean }) {
  if (!isRepeat && !anonymised) return null
  return (
    <>
      {isRepeat && (
        <>
          {' '}
          <span className="adm-badge">Repeat</span>
        </>
      )}
      {anonymised && (
        <>
          {' '}
          <span className="adm-badge off">Anonymised</span>
        </>
      )}
    </>
  )
}

/** Shown when phone codes are switched on but cannot be sent: the Finder then opens without one. */
export function PhoneOtpBanner({ state }: { state: PhoneOtpState | null }) {
  if (!state?.switchedOn || state.inForce) return null
  return (
    <div className="callout" role="status">
      <p style={{ marginTop: 0 }}>
        <strong>Phone codes are switched on but cannot be sent</strong>
        {state.reason ? `: ${state.reason}` : '.'}
      </p>
      <p>Until this is fixed, students open the College Finder's full list without confirming their number.</p>
    </div>
  )
}

/** "Sheet sent · Email waiting": one badge per channel, coloured by its delivery status. */
export function DeliveryBadges({ deliveries }: { deliveries: { channel: ChannelName; status: DeliveryStatus }[] }) {
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
      {deliveries.map((d) => (
        <span
          key={d.channel}
          className={d.status === 'SENT' ? 'adm-badge on' : d.status === 'FAILED' ? 'adm-badge off' : 'adm-badge'}
        >
          {CHANNEL_LABEL[d.channel]} {DELIVERY_LABEL[d.status]}
        </span>
      ))}
    </span>
  )
}

/** A notice for each alert channel that cannot send yet. Enquiries still arrive and wait. */
export function ChannelBanner({ channels, isAdmin }: { channels: EnquiryChannel[]; isAdmin: boolean }) {
  const off = channels.filter((c) => !c.ready)
  if (off.length === 0) return null
  return (
    <div className="callout" role="status">
      {off.map((c) => (
        <p key={c.channel} style={{ marginTop: 0 }}>
          <strong>{CHANNEL_NAME[c.channel]} is not set up yet</strong>
          {c.reason ? `: ${c.reason}` : '.'}
          {isAdmin && c.reason?.includes(ALERT_EMAILS_SETTING) && (
            <>
              {' '}
              <Link to={`/admin/settings/${ALERT_EMAILS_SETTING}`}>Add counsellor addresses in Settings</Link>
            </>
          )}
        </p>
      ))}
      <p>Enquiries are still saved here. They are sent there once it is set up.</p>
    </div>
  )
}
