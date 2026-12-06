import { Link } from 'react-router'
import { CLOSED_NAVIGATION } from '../../data/navigation'
import { OPEN_BEFORE_LAUNCH, type ComingSoonData } from '../../launch'
import { Icon } from '../Icon'
import { BrandBar } from './BrandBar'
import { mailHref, SiteDataContext, telHref } from './config'
import { SiteFooter } from './SiteFooter'

const contactStyle = { display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44 }

/** The page every closed public URL shows while site.publicLaunched is false. */
export function ComingSoon({ siteConfig, year }: ComingSoonData) {
  const brandName = siteConfig.brand.name
  const { phone, email } = siteConfig.contact
  return (
    <SiteDataContext value={{ admin: false, siteConfig, year, navigation: CLOSED_NAVIGATION }}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
        <BrandBar />
        <main id="main" className="section" style={{ flex: 1, display: 'grid', alignItems: 'center' }}>
          <div className="wrap" style={{ width: '100%' }}>
            <div className="visa security" style={{ maxWidth: 600, margin: '0 auto', textAlign: 'center' }}>
              <div style={{ padding: '20px 8px' }}>
                {/* Caret browsing would draw the text caret, in the action colour, beside the heading. */}
                <h1 style={{ caretColor: 'transparent' }}>{brandName ?? 'Coming soon'}</h1>
                <p className="lead" style={{ margin: '12px auto 0' }}>
                  Our full website is coming soon.
                </p>
                {OPEN_BEFORE_LAUNCH.map(({ path, label, note, asLink }) =>
                  asLink ? (
                    <p key={path} className="small" style={{ margin: '20px auto 0' }}>
                      {note} <Link to={path}>{label}</Link>
                    </p>
                  ) : (
                    <div key={path} style={{ marginTop: 16 }}>
                      <p style={{ margin: '0 auto 20px' }}>{note}</p>
                      <Link className="btn btn-primary" to={path}>
                        {label} <Icon name="arrow" />
                      </Link>
                    </div>
                  ),
                )}
                {(phone || email) && (
                  <p
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                      gap: '0 24px',
                      margin: '20px auto 0',
                    }}
                  >
                    {phone && (
                      <a href={telHref(phone)} style={contactStyle}>
                        <Icon name="phone" size={18} /> {phone}
                      </a>
                    )}
                    {email && (
                      <a href={mailHref(email)} style={contactStyle}>
                        <Icon name="mail" size={18} /> {email}
                      </a>
                    )}
                  </p>
                )}
              </div>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    </SiteDataContext>
  )
}
