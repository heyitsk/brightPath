import { Link } from 'react-router'
import { Icon } from '../Icon'
import type { Category } from '../rank/labels'
import { compareHref, MAX_COLLEGES } from './compare'
import type { Pick, Picks } from './use-picks'

/** The tick box on a college card. Off while three others are ticked; hidden without JavaScript (CSS). */
export function PickBox({ picks, college }: { picks: Picks; college: Pick }) {
  const checked = picks.list.some((p) => p.slug === college.slug)
  return (
    <label className="check pick">
      <input
        type="checkbox"
        checked={checked}
        disabled={!checked && picks.list.length >= MAX_COLLEGES}
        onChange={() => picks.toggle(college)}
        aria-label={`Compare ${college.name}`}
      />
      <span>Compare</span>
    </label>
  )
}

/**
 * What is ticked, and the way to the comparison. Put it last in the results: it sticks to the bottom
 * of the screen while they are in view, above the phone tab bar, and never covers the page's footer.
 */
export function PickBar({ picks, category }: { picks: Picks; category?: Category }) {
  const { list } = picks
  if (!list.length) return null
  return (
    <section className="pick-bar" aria-label="Colleges to compare">
      <ul>
        {list.map((p) => (
          <li key={p.slug}>
            <button type="button" onClick={() => picks.toggle(p)} aria-label={`Remove ${p.name}`}>
              <span>{p.name}</span> <Icon name="close" size={14} />
            </button>
          </li>
        ))}
      </ul>
      <div className="pick-go">
        <span role="status">{list.length === 1 ? 'Tick one more college' : `${list.length} of ${MAX_COLLEGES} chosen`}</span>
        <button className="btn btn-light" type="button" onClick={picks.clear}>
          Clear
        </button>
        {list.length > 1 && (
          <Link className="btn btn-primary" to={compareHref(list.map((p) => p.slug), category)}>
            Compare {list.length}
          </Link>
        )}
      </div>
    </section>
  )
}
