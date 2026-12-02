import { createContext, useContext } from 'react'
import { useRouteLoaderData } from 'react-router'
import type { PublicRootData } from '../../root'

/** The official name, only for the admin, which loads no site config. Public pages use brand.name. */
export const ADMIN_BRAND_NAME = 'MBBS Path Finder'

/** Site data for the coming soon page, which shows instead of a page that has root loader data. */
export const SiteDataContext = createContext<PublicRootData | null>(null)

/** Root loader data: site config and navigation. Available on every public page. */
export function useRootData() {
  const provided = useContext(SiteDataContext)
  const loaded = useRouteLoaderData('root') as PublicRootData | { admin: true } | undefined
  const data = provided ?? loaded
  if (!data || data.admin) throw new Error('Site data is not loaded on admin pages.')
  return data
}

export function useSiteConfig() {
  return useRootData().siteConfig
}

export function telHref(phone: string | null) {
  return phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : undefined
}

export function whatsappHref(number: string | null) {
  return number ? `https://wa.me/${number.replace(/\D/g, '')}` : undefined
}

export function mailHref(email: string | null) {
  return email ? `mailto:${email}` : undefined
}

/** Disclaimer text by key from /site/config. Never fall back to a typed copy. */
export function useDisclaimer(key: string) {
  return useSiteConfig().disclaimers[key]?.text ?? null
}
