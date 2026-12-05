import type { Ref } from 'react'
import { hasAbroad, type Navigation } from '../../data/navigation'
import { Icon } from '../Icon'
import { MenuLink } from './MenuLink'

export const MOBILE_NAV_ID = 'mnav'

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
  // The phone sheet has no finder button, so "Study in India" needs colleges or states.
  const india = explore.indiaColleges.length > 0 || explore.states.length > 0
  const links = [...tools.map((t) => t.item), about, contact].filter((item) => item.published)
  return (
    <nav className={open ? 'mobile-nav open' : 'mobile-nav'} id={MOBILE_NAV_ID} aria-label="Main">
      {(hasAbroad(explore) || india) && (
        <>
          <p className="m-title">Explore colleges</p>
          <div className="m-explore">
            {hasAbroad(explore) && (
              <>
                <p className="m-label">
                  <Icon name="plane" size={16} /> Study abroad
                </p>
                {explore.countries.map((c, i) => (
                  <details key={c.href} open={i === 0}>
                    <summary>
                      {c.label}
                      {c.published && c.total != null && <span className="cnt">{c.total}</span>}
                      {c.alert && (
                        <>
                          {' '}
                          <span className="mark red" style={{ marginLeft: 6 }}>
                            <Icon name="alert" size={12} /> {c.alert.mobile}
                          </span>
                        </>
                      )}
                      <Icon name="chevron" size={18} />
                    </summary>
                    <ul>
                      {c.mobileColleges.map((college) => (
                        <li key={college.href}>
                          <MenuLink item={college} />
                        </li>
                      ))}
                      {c.published && c.total != null && (
                        <li>
                          <MenuLink className="mega-all" item={c}>
                            {c.total === 1 ? 'The 1 college' : `All ${c.total} colleges`} <Icon name="arrow" size={14} />
                          </MenuLink>
                        </li>
                      )}
                    </ul>
                  </details>
                ))}
              </>
            )}
            {india && (
              <>
                <p className="m-label">
                  <Icon name="flag" size={16} /> Study in India
                </p>
                {explore.indiaColleges.length > 0 && (
                  <details>
                    <summary>
                      Colleges in India
                      <Icon name="chevron" size={18} />
                    </summary>
                    <ul>
                      {explore.indiaColleges.map((college) => (
                        <li key={college.href}>
                          <MenuLink item={college} />
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {explore.states.length > 0 && (
                  <details>
                    <summary>
                      NEET counselling by state
                      <Icon name="chevron" size={18} />
                    </summary>
                    <ul>
                      {explore.states.map((s) => (
                        <li key={s.href}>
                          <MenuLink item={s} />
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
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
