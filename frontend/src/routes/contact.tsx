import { Fragment } from 'react'
import { ContentPage } from '../components/pages/ContentPage'
import { contentMeta } from '../components/pages/content-meta'
import { PageError } from '../components/shared/PageError'
import { mailHref, telHref, useSiteConfig, whatsappHref } from '../components/site/config'
import { TalkToCounsellor } from '../components/site/TalkToCounsellor'
import { loadFixedPage } from '../data/pages.server'
import type { Route } from './+types/contact'

/** The published Contact page (kind CONTACT), at /contact whatever its slug. */
export function loader({ request, context }: Route.LoaderArgs) {
  return loadFixedPage(request, context, 'CONTACT')
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data }) => contentMeta(data)

export default function Contact({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <ContentPage data={loaderData}>
        <ContactDetails />
      </ContentPage>
      <TalkToCounsellor source="CONTACT" />
    </>
  )
}

/** Phone, WhatsApp, email, office and call-back hours from /site/config. Each line only when set. */
function ContactDetails() {
  const { phone, whatsapp, email, officeAddress, callbackHours } = useSiteConfig().contact
  // The business phone takes WhatsApp too, unless a separate WhatsApp number is set.
  const chat = whatsapp ?? phone
  const rows = [
    phone && { label: 'Phone', value: <a href={telHref(phone)}>{phone}</a> },
    chat && {
      label: 'WhatsApp',
      value: (
        <a href={whatsappHref(chat)} rel="noopener noreferrer" target="_blank">
          {chat}
        </a>
      ),
    },
    email && { label: 'Email', value: <a href={mailHref(email)}>{email}</a> },
    officeAddress && { label: 'Office', value: <span style={{ whiteSpace: 'pre-line' }}>{officeAddress}</span> },
    callbackHours && { label: 'Call-back hours', value: callbackHours },
  ].filter((r) => !!r)
  if (rows.length === 0) return null
  return (
    <>
      <h2 id="details">Contact details</h2>
      <dl className="kv">
        {rows.map((r) => (
          <Fragment key={r.label}>
            <dt>{r.label}</dt>
            <dd style={{ overflowWrap: 'anywhere' }}>{r.value}</dd>
          </Fragment>
        ))}
      </dl>
    </>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
