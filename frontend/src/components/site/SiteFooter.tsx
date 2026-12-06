import { PLACE_PAGES_LIVE } from '../../features'
import { Icon } from '../Icon'
import { MenuLink } from './MenuLink'
import { mailHref, telHref, useDisclaimer, useRootData } from './config'
import { MissingDisclaimer } from './MissingDisclaimer'

/** India only while the country and state pages are hidden (PLACE_PAGES_LIVE in features.ts). */
const FOOTER_BLURB = PLACE_PAGES_LIVE
  ? 'Counselling for MBBS admission in India and abroad. We show where every number comes from and when we last checked it.'
  : 'Counselling for MBBS admission in India. We show where every number comes from and when we last checked it.'

export function SiteFooter() {
  const { siteConfig, navigation, year } = useRootData()
  const { phone, email, officeAddress } = siteConfig.contact
  const { legalName, registrationDetails } = siteConfig.company
  const brand = siteConfig.brand.name
  const companyLine = [legalName ? `© ${year} ${legalName}` : `© ${year}`, registrationDetails].filter(Boolean).join(' · ')
  const notGuaranteed = useDisclaimer('NOT_GUARANTEED')
  const foreignColleges = useDisclaimer('FOREIGN_COLLEGES_NMC')

  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-grid">
          <div>
            {brand && (
              <p className="brand-name" style={{ fontSize: '1.25rem' }}>
                {brand}
              </p>
            )}
            <p style={{ color: 'var(--cover-muted)' }}>{FOOTER_BLURB}</p>
            <ul>
              {phone && (
                <li>
                  <a href={telHref(phone)}>
                    <Icon name="phone" size={16} />
                    &nbsp; <span>{phone}</span>&nbsp;(call or WhatsApp)
                  </a>
                </li>
              )}
              {email && (
                <li>
                  <a href={mailHref(email)}>
                    <Icon name="mail" size={16} />
                    &nbsp; <span>{email}</span>
                  </a>
                </li>
              )}
              {officeAddress && (
                <li>
                  <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', minHeight: 36 }}>
                    <Icon name="pin" size={16} /> {officeAddress}
                  </span>
                </li>
              )}
            </ul>
          </div>
          {navigation.footer.map((col) => (
            <div key={col.title}>
              <h2>{col.title}</h2>
              <ul>
                {col.items.map((item) => (
                  <li key={item.label}>
                    <MenuLink item={item} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="foot-legal">
          {notGuaranteed ? <p>{notGuaranteed}</p> : <MissingDisclaimer name="NOT_GUARANTEED" />}
          {foreignColleges ? <p>{foreignColleges}</p> : <MissingDisclaimer name="FOREIGN_COLLEGES_NMC" />}
          <p>{companyLine}</p>
          <p>
            Designed and maintained by{' '}
            <a href="https://click72.com/" target="_blank" rel="noopener">
              Click 72
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
