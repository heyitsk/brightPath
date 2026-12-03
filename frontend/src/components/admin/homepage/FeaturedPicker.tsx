import { useState } from 'react'
import { Form, useNavigation } from 'react-router'
import type { Opt } from '../crud/types'
import { FEATURED_MAX, type FeaturedItem } from './body'

type Picked = { slug: string; name: string | null; stale: boolean }

/**
 * One ordered featured list on the home page (countries or colleges): pick from what is live,
 * reorder, remove, at most 8. Items that are no longer live carry a warning: the home page hides
 * them and the API refuses to save a list that still has them. The page shows the save result as a toast;
 * a refused item gets its message next to it.
 */
export function FeaturedPicker(props: {
  intent: 'featured-countries' | 'featured-colleges'
  /** "country" / "college" and its plural, for labels. */
  noun: string
  nouns: string
  saved: FeaturedItem[]
  /** Live items to pick from: value = slug. */
  options: Opt[]
  /** 422 messages by row number ("0", "1"…), from the last save of this list. */
  rowErrors: Record<string, string>
}) {
  const { intent, noun, nouns, saved, options, rowErrors } = props
  const busy = useNavigation().state !== 'idle'
  const [rows, setRows] = useState<Picked[]>(saved)
  // Start again from the stored list when it changes (a save got through). A failed save or a save of
  // another part of the page keeps the list as edited. Not done with a `key` (remounts left stale DOM).
  const json = JSON.stringify(saved)
  const [seen, setSeen] = useState(json)
  if (json !== seen) {
    setSeen(json)
    setRows(saved)
  }
  const [typed, setTyped] = useState('')
  const [addError, setAddError] = useState<string>()

  const picked = new Set(rows.map((r) => r.slug))
  const choices = options.filter((o) => !picked.has(o.value))
  const full = rows.length >= FEATURED_MAX
  const staleCount = rows.filter((r) => r.stale).length
  const listId = `${intent}-options`
  const inputId = `${intent}-add`

  const add = () => {
    const text = typed.trim().toLowerCase()
    const match = choices.find((o) => o.label.toLowerCase() === text || o.value === text)
    if (!match) {
      setAddError(`Choose a live ${noun} from the list.`)
      return
    }
    setRows((rs) => [...rs, { slug: match.value, name: match.label, stale: false }])
    setTyped('')
    setAddError(undefined)
  }
  const move = (i: number, by: -1 | 1) =>
    setRows((rs) => {
      const out = [...rs]
      ;[out[i], out[i + by]] = [out[i + by], out[i]]
      return out
    })

  return (
    <Form method="post" className="adm-form adm-wide" preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      {rows.map((r) => (
        <input key={r.slug} type="hidden" name="slug" value={r.slug} />
      ))}
      {staleCount > 0 && (
        <p className="err-msg" role="alert">
          {staleCount === 1 ? `1 ${noun} below is` : `${staleCount} ${nouns} below are`} no longer live, so the home page
          hides {staleCount === 1 ? 'it' : 'them'}. Remove {staleCount === 1 ? 'it' : 'them'} before saving: only live items
          can be saved.
        </p>
      )}

      {rows.length === 0 ? (
        <p>None picked. The home page leaves this list out until one is added.</p>
      ) : (
        <ol style={{ margin: '0 0 16px', paddingLeft: 24, display: 'grid', gap: 12 }}>
          {rows.map((r, i) => (
            <li key={r.slug}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                <strong>{r.name ?? r.slug}</strong>
                {r.stale && <span className="adm-badge off">{r.name === null ? 'No longer exists' : 'Not live: hidden on the site'}</span>}
              </div>
              {rowErrors[String(i)] && <p className="err-msg">{rowErrors[String(i)]}</p>}
              <div className="adm-actions" style={{ gap: 8 }}>
                <button className="btn btn-secondary adm-btn-sm" type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${r.name ?? r.slug} up`}>
                  Up
                </button>
                <button
                  className="btn btn-secondary adm-btn-sm"
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === rows.length - 1}
                  aria-label={`Move ${r.name ?? r.slug} down`}
                >
                  Down
                </button>
                <button
                  className="btn btn-secondary adm-btn-sm"
                  type="button"
                  onClick={() => setRows((rs) => rs.filter((x) => x.slug !== r.slug))}
                  aria-label={`Remove ${r.name ?? r.slug}`}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className={addError ? 'field err' : 'field'}>
        <label htmlFor={inputId}>Add a {noun}</label>
        <div className="adm-actions" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <input
            className="input"
            id={inputId}
            list={listId}
            value={typed}
            disabled={full}
            autoComplete="off"
            onChange={(e) => {
              setTyped(e.target.value)
              setAddError(undefined)
            }}
            onKeyDown={(e) => {
              // Enter adds the item instead of sending the form.
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
            }}
            aria-invalid={addError ? true : undefined}
            aria-describedby={`${inputId}-hint${addError ? ` ${inputId}-err` : ''}`}
          />
          <button className="btn btn-secondary" type="button" onClick={add} disabled={full || typed.trim() === ''}>
            Add
          </button>
        </div>
        <datalist id={listId}>
          {choices.map((o) => (
            <option key={o.value} value={o.label} />
          ))}
        </datalist>
        <p className="hint" id={`${inputId}-hint`}>
          {full
            ? `Up to ${FEATURED_MAX}. Remove one to add another.`
            : `Type to search the live ${nouns} (${choices.length} to choose from). Up to ${FEATURED_MAX}, shown in this order.`}
        </p>
        {addError && (
          <p className="err-msg" id={`${inputId}-err`}>
            {addError}
          </p>
        )}
      </div>

      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : `Save featured ${nouns}`}
      </button>
    </Form>
  )
}
