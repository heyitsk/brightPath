import { Form, Link } from 'react-router'
import type { CollegeCard } from '../../data/colleges'
import { collegePlace } from '../college/college-data'
import type { Category } from '../rank/labels'
import { compareHref, PATH } from './compare'

/** What the search found; null = it could not be run. */
export type Found = { items: CollegeCard[]; total: number } | null

/** Search for a college and add it. Both are plain page addresses, so it also works without JavaScript. */
export function AddCollege(props: { slugs: string[]; category: Category; q: string; found: Found; busy: boolean }) {
  const { slugs, category, q, found, busy } = props
  const first = slugs.length === 0
  return (
    <section className="visa security cmp-add" aria-labelledby="add-college">
      <h2 id="add-college">{first ? 'Choose the first college' : slugs.length === 1 ? 'Add a college to compare with' : 'Add a third college'}</h2>
      <Form method="get" action={PATH} role="search" preventScrollReset>
        {!first && <input type="hidden" name="slugs" value={slugs.join(',')} />}
        {category !== 'GENERAL' && <input type="hidden" name="category" value={category} />}
        <div className="field">
          <label htmlFor="cmp-q">College name or city</label>
          <div className="cmp-search">
            <input className="input" id="cmp-q" name="q" type="search" maxLength={100} defaultValue={q} key={q} required />
            <button className="btn btn-secondary" type="submit">
              {busy ? 'Searching…' : 'Search'}
            </button>
          </div>
        </div>
      </Form>
      {q && (
        <div role="status">
          {found === null ? (
            <p>We could not search just now. Please try again in a moment.</p>
          ) : found.items.length === 0 ? (
            <p>{found.total > 0 ? 'The colleges found are already in your comparison.' : `No college found for “${q}”. Check the spelling, or try the city.`}</p>
          ) : (
            <ul className="cmp-found">
              {found.items.map((c) => (
                <li key={c.slug}>
                  <span>
                    <b>{c.name}</b>
                    <span className="small muted">{collegePlace(c)}</span>
                  </span>
                  <Link className="btn btn-secondary" to={compareHref([...slugs, c.slug], category)} aria-label={`Add ${c.name}`} preventScrollReset>
                    Add
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {found && found.total > found.items.length && found.items.length > 0 && (
            <p className="small muted">Not here? Type more of the name.</p>
          )}
        </div>
      )}
    </section>
  )
}
