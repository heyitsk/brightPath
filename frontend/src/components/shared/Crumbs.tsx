import type { NavItem } from '../../data/navigation'
import { MenuLink } from '../site/MenuLink'

/** Breadcrumb trail. Parents whose page is not published are left out; the last item is the page. */
export function Crumbs({ parents, current }: { parents: NavItem[]; current: string }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        {parents
          .filter((p) => p.published)
          .map((p) => (
            <li key={p.label}>
              <MenuLink item={p} />
            </li>
          ))}
        <li aria-current="page">{current}</li>
      </ol>
    </nav>
  )
}
