import { Form } from 'react-router'
import { abroadListHref, COLLEGES } from '../../data/navigation'
import { Icon } from '../Icon'
import { formatNumber } from '../shared/format'
import { MenuLink } from './MenuLink'

/** "View all 16 colleges" (or "… colleges abroad"); without the number while it is unknown (null). */
export function ViewAllColleges({ total, abroad = false }: { total: number | null; abroad?: boolean }) {
  return (
    <MenuLink className="btn btn-primary btn-block" item={abroad ? { ...COLLEGES, href: abroadListHref() } : COLLEGES}>
      {total === null ? 'View all colleges' : total === 1 ? 'View the 1 college' : `View all ${formatNumber(total)} colleges`}
      {abroad && ' abroad'}{' '}
      <Icon name="arrow" size={18} />
    </MenuLink>
  )
}

/** The menus' college search. It opens the college list, also without JavaScript. */
export function CollegeSearch({ button }: { button: 'btn-secondary' | 'btn-light' }) {
  return (
    <Form className="menu-search" method="get" action={COLLEGES.href} role="search" aria-label="Colleges in India">
      <input
        className="input"
        name="q"
        type="search"
        maxLength={100}
        placeholder="College name or city"
        aria-label="College name or city"
      />
      <button className={`btn ${button}`} type="submit">
        Search
      </button>
    </Form>
  )
}
