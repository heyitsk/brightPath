import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { checkedOn, formatDate, NO_DATE } from './format'

/** One source as the pages show it: what it is, who published it, where it is and when it was checked. */
export type SourceItem = {
  title: string
  publisher?: string | null
  url: string | null
  checkedAt: string | null
}

/**
 * "Sources and dates": every source with the date it was last checked. Renders nothing for an
 * empty list. `footnote` goes under the list (the college page asks for corrections there).
 *
 * `layout`:
 * - `columns`: the v3 `.srcs` list, the date in its own right-hand column. Only on the college and
 *   state pages, whose page CSS (college.css, state.css) styles it.
 * - `inline` (default): "Source ↗ · checked 8 Dec 2026", styled by styles/sources.css, for pages
 *   without that page CSS (country, NEET guides, About, Contact, How we check, legal pages).
 */
export function SourcesList({
  sources,
  footnote,
  id = 'sources',
  layout = 'inline',
}: {
  sources: SourceItem[]
  footnote?: ReactNode
  id?: string
  layout?: 'columns' | 'inline'
}) {
  if (!sources.length) return null
  const columns = layout === 'columns'
  return (
    <>
      <h2 id={id}>Sources and dates</h2>
      <ul className={columns ? 'srcs' : 'src-list'}>
        {sources.map((s, i) => {
          const label = s.publisher && s.publisher !== s.title ? `${s.title} (${s.publisher})` : s.title
          const key = `${i}-${s.title}-${s.url ?? ''}`
          if (columns) {
            return (
              <li key={key}>
                {s.url ? (
                  <a href={s.url} rel="noopener noreferrer" target="_blank">
                    {label} <Icon name="ext" size={14} />
                  </a>
                ) : (
                  <span>{label}</span>
                )}
                <span className="when">{s.checkedAt ? formatDate(s.checkedAt) : NO_DATE}</span>
              </li>
            )
          }
          return (
            <li key={key}>
              {s.url ? (
                <a className="src-name" href={s.url} rel="noopener noreferrer" target="_blank">
                  {label}
                  <Icon name="ext" size={14} />
                </a>
              ) : (
                <span className="src-name">{label}</span>
              )}
              <span className="when">
                <span className="sep" aria-hidden="true">
                  ·
                </span>
                {checkedOn(s.checkedAt)}
              </span>
            </li>
          )
        })}
      </ul>
      {footnote && (
        <p className="small muted" style={{ marginTop: 12 }}>
          {footnote}
        </p>
      )}
    </>
  )
}
