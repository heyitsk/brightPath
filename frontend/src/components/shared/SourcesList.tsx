import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { formatDate, NO_DATE } from './format'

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
 */
export function SourcesList({ sources, footnote, id = 'sources' }: { sources: SourceItem[]; footnote?: ReactNode; id?: string }) {
  if (!sources.length) return null
  return (
    <>
      <h2 id={id}>Sources and dates</h2>
      <ul className="srcs">
        {sources.map((s, i) => {
          const label = s.publisher && s.publisher !== s.title ? `${s.title} (${s.publisher})` : s.title
          return (
            <li key={`${i}-${s.title}-${s.url ?? ''}`}>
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
