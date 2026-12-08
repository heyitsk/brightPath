import { Link } from 'react-router'
import { pagePath } from '../../data/page-paths'
import type { GuideCard } from '../../data/pages.server'
import { Icon } from '../Icon'
import { formatDate } from '../shared/format'
import { plainSummary } from './plain-summary'

/** "Checked 12 Oct 2026" when staff recorded a check date, else when it was last changed. */
const dateLine = (g: GuideCard) => (g.lastCheckedAt ? `Checked ${formatDate(g.lastCheckedAt)}` : `Updated ${formatDate(g.updatedAt)}`)

/** Guide cards from GET /guides, in the staff's order (styles: .guides in home.css). */
export function GuideList({ guides, showDate = false }: { guides: GuideCard[]; showDate?: boolean }) {
  return (
    <ul className="guides">
      {guides.map((g) => (
        <li key={g.slug}>
          <Link to={pagePath('GUIDE', g.slug)} prefetch="intent">
            <b style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {g.title}
              <span>{[plainSummary(g.summary), showDate ? dateLine(g) : ''].filter(Boolean).join(' · ')}</span>
            </b>
            <Icon name="arrow" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
