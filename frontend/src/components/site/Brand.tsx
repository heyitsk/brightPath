import { Link } from 'react-router'
import { PLACE_PAGES_LIVE } from '../../features'
import { useSiteConfig } from './config'

/**
 * The logo image in public/, or null to show the brand name as text instead. The logo already
 * spells out the name, so while it is set the name text is only for screen readers.
 * This is the only place to set it.
 */
const LOGO_SRC = '/logo.png' as string | null

/** India only while the country and state pages are hidden (PLACE_PAGES_LIVE in features.ts). */
const TAGLINE = PLACE_PAGES_LIVE ? 'MBBS admissions, India and abroad' : 'MBBS admissions in India'

/** Brand link at the start of every public header. Says "Home" while the brand name is not set. */
export function Brand() {
  const brandName = useSiteConfig().brand.name
  return (
    <Link className="brand" to="/">
      {/* 1173 x 449 source: 40 px tall on phones, 48 px from 600 px up. */}
      {LOGO_SRC && (
        <img src={LOGO_SRC} alt="" width={125} height={48} className="h-10 w-auto min-[600px]:h-12" />
      )}
      <span className={LOGO_SRC ? 'sr-only' : 'brand-name'}>
        {brandName ?? 'Home'}
        <small>{TAGLINE}</small>
      </span>
    </Link>
  )
}
