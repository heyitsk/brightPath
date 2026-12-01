import { Link } from 'react-router'
import { useSiteConfig } from './config'

/**
 * The logo image, for example '/logo.svg' in public/. null until a real logo exists: the header
 * then shows the brand name alone. This is the only place to set it.
 */
const LOGO_SRC = null as string | null

/** Brand link at the start of every public header. Says "Home" while the brand name is not set. */
export function Brand() {
  const brandName = useSiteConfig().brand.name
  return (
    <Link className="brand" to="/">
      {LOGO_SRC && <img src={LOGO_SRC} alt="" height={36} />}
      <span className="brand-name">
        {brandName ?? 'Home'}
        <small>MBBS admissions, India and abroad</small>
      </span>
    </Link>
  )
}
