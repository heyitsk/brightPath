import { useLocation } from 'react-router'
import { Icon } from '../Icon'
import { MenuLink } from './MenuLink'
import { useRootData } from './config'
import { tabBarItems } from './tabs'

/** Fixed bottom bar below 1080 px. root.tsx renders it only when tabBarItems() (tabs.ts) has tabs. */
export function TabBar() {
  const { navigation, siteConfig } = useRootData()
  const { pathname } = useLocation()
  return (
    <nav className="tabbar" aria-label="Quick links">
      {tabBarItems(navigation, siteConfig.contact).map(({ icon, label, talk, link }) => {
        const className = talk ? 'talk' : undefined
        const content = (
          <>
            <Icon name={icon} size={22} />
            <span>{label}</span>
          </>
        )
        return 'page' in link ? (
          <MenuLink
            key={label}
            item={link.page}
            className={className}
            aria-current={pathname === link.page.href ? 'page' : undefined}
          >
            {content}
          </MenuLink>
        ) : (
          <a key={label} href={link.href} className={className}>
            {content}
          </a>
        )
      })}
    </nav>
  )
}
