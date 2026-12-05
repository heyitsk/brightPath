import { Link } from 'react-router'
import { PLACE_PAGES_LIVE } from '../../features'
import { useSiteConfig } from './config'

/**
 * The logo image, for example '/logo.svg' in public/. null until a real logo exists: the header
 * then shows the brand name alone. This is the only place to set it.
 */
const LOGO_SRC = null as string | null

/** India only while the country and state pages are hidden (PLACE_PAGES_LIVE in features.ts). */
const TAGLINE = PLACE_PAGES_LIVE ? 'MBBS admissions, India and abroad' : 'MBBS admissions in India'

/** Brand link at the start of every public header. Says "Home" while the brand name is not set. */
export function Brand() {
  const brandName = useSiteConfig().brand.name
  return (
    <Link className="brand" to="/">
      {LOGO_SRC && <img src={LOGO_SRC} alt="" height={36} />}
      <span className="brand-name">
        {brandName ?? 'Home'}
        <small>{TAGLINE}</small>
      </span>
    </Link>
  )
}
