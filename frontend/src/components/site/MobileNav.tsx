import type { Ref } from 'react'
import { abroadListHref, abroadTotal, COLLEGES, hasAbroad, hasExplore, type Navigation } from '../../data/navigation'
import { Icon } from '../Icon'
import { formatNumber } from '../shared/format'
import { CollegeSearch, ViewAllColleges } from './CollegeSearch'
import { MenuLink } from './MenuLink'

export const MOBILE_NAV_ID = 'mnav'
/** States in the phone sheet (the desktop menu shows six). */
const PHONE_STATES = 5
/** Countries in the phone sheet (the desktop menu shows all). */
const PHONE_COUNTRIES = 6

/** Menu button below 1080 px. Opens the navy sheet. */
export function MobileNavButton({
  open,
  onToggle,
  ref,
}: {
  open: boolean
  onToggle: () => void
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      type="button"
      className="menu-btn"
      aria-label={open ? 'Close menu' : 'Open menu'}
      aria-expanded={open}
      aria-controls={MOBILE_NAV_ID}
      onClick={onToggle}
    >
      <Icon name={open ? 'close' : 'menu'} size={24} />
    </button>
  )
}

/**
 * The phone menu sheet: explore groups, course and exam groups, tool links. The navigation data
 * holds only published items (publishedOnly() in data/navigation.ts); single links and groups
 * that are not published or have nothing in them are left out here.
 */
export function MobileNav({ navigation, open }: { navigation: Navigation; open: boolean }) {
  const { explore, dropdowns, tools, about, contact } = navigation
  const { india } = explore
  const total = abroadTotal(explore)
  const links = [...tools.map((t) => t.item), about, contact].filter((item) => item.published)
  return (
    <nav className={open ? 'mobile-nav open' : 'mobile-nav'} id={MOBILE_NAV_ID} aria-label="Main">
      {hasExplore(explore) && (
        <>
          <p className="m-title">Explore colleges</p>
          <div className="m-explore">
            {hasAbroad(explore) && (
              <details>
                <summary>
                  <span className="m-flag">
                    <Icon name="plane" size={16} />
                  </span>
                  Study abroad
                  <Icon name="chevron" size={18} />
                </summary>
                <div className="m-india">
                  <ul>
                    {explore.countries.slice(0, PHONE_COUNTRIES).map((c) => (
                      <li key={c.href}>
                        <MenuLink item={c}>
                          {c.label}{' '}
                          {c.alert && (
                            <span className="mark red" style={{ marginLeft: 8 }}>
                              <Icon name="alert" size={12} /> NMC alert
                            </span>
                          )}{' '}
                          {c.count > 0 && <span className="cnt">{formatNumber(c.count)}</span>}
                        </MenuLink>
                      </li>
                    ))}
                    {total > 0 && (
                      <li>
                        <MenuLink className="mega-all" item={{ ...COLLEGES, href: abroadListHref() }}>
                          {explore.countries.length === 1 ? 'The 1 country' : `All ${explore.countries.length} countries`}{' '}
                          <Icon name="arrow" size={14} />
                        </MenuLink>
                      </li>
                    )}
                  </ul>
                  {total > 0 && <ViewAllColleges total={total} abroad />}
                </div>
              </details>
            )}
            {india && (
              <details>
                <summary>
                  <span className="m-flag">
                    <Icon name="flag" size={16} />
                  </span>
                  Study in India
                  <Icon name="chevron" size={18} />
                </summary>
                <div className="m-india">
                  <CollegeSearch button="btn-light" />
                  {india.types.length > 0 && (
                    <div className="chips">
                      {india.types.map((t) => (
                        <MenuLink className="chip" key={t.href} item={t}>
                          <span>
                            {t.label} ({formatNumber(t.count)})
                          </span>
                        </MenuLink>
                      ))}
                    </div>
                  )}
                  {india.states.length > 0 && (
                    <ul>
                      {india.states.slice(0, PHONE_STATES).map((s) => (
                        <li key={s.href}>
                          <MenuLink item={s}>
                            {s.label} <span className="cnt">{formatNumber(s.count)}</span>
                          </MenuLink>
                        </li>
                      ))}
                    </ul>
                  )}
                  <ViewAllColleges total={india.total} />
                </div>
              </details>
            )}
          </div>
        </>
      )}
      {dropdowns.length > 0 && (
        <>
          <p className="m-label">
            <Icon name="book" size={16} /> Courses and exams
          </p>
          <div className="m-explore">
            {dropdowns.map((menu) => (
              <details key={menu.id}>
                <summary>
                  {menu.label}
                  <Icon name="chevron" size={18} />
                </summary>
                <ul>
                  {menu.mobileItems.map((item) => (
                    <li key={item.href + item.label}>
                      <MenuLink item={item} />
                    </li>
                  ))}
                  {menu.seeAll.published && (
                    <li>
                      <MenuLink className="mega-all" item={menu.seeAll}>
                        See all <Icon name="arrow" size={14} />
                      </MenuLink>
                    </li>
                  )}
                </ul>
              </details>
            ))}
          </div>
        </>
      )}
      {links.length > 0 && (
        <>
          <p className="m-label">
            <Icon name="chart" size={16} /> Tools
          </p>
          <div className="m-links">
            {links.map((item) => (
              <MenuLink key={item.href} item={item} />
            ))}
          </div>
        </>
      )}
    </nav>
  )
}
