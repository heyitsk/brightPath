import type { Navigation } from '../../data/navigation'
import type { SiteConfig } from '../../root'
import type { IconName } from '../Icon'
import { telHref, whatsappHref } from './config'

export type Tab = {
  icon: IconName
  label: string
  talk?: boolean
  /** A published page, or an outside link (call or WhatsApp) for the talk tab. */
  link: { page: Navigation['tabs'][number]['item'] } | { href: string }
}

/** The bar is left out when it would have fewer tabs than this. */
const MIN_TABS = 2

/**
 * The tabs visitors see: those whose page is published. While the contact page is not published,
 * "Talk to us" calls the phone number from /site/config, or opens WhatsApp when there is no phone,
 * and is left out when there is neither. Fewer than two tabs: no bar (empty list).
 */
export function tabBarItems(navigation: Navigation, contact: SiteConfig['contact']): Tab[] {
  const tabs = navigation.tabs.flatMap(({ icon, label, item, talk }): Tab[] => {
    if (item.published) return [{ icon, label, talk, link: { page: item } }]
    if (!talk) return []
    const href = telHref(contact.phone) ?? whatsappHref(contact.whatsapp)
    return href ? [{ icon, label, talk, link: { href } }] : []
  })
  return tabs.length >= MIN_TABS ? tabs : []
}
