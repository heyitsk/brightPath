import type { ReactNode } from 'react'
import type { Opt } from '../crud/types'
import { showDate, today } from '../crud/util'
import { countName, cpId } from './body'
import { useRows } from './hooks'

export function RowControls(props: { what: string; i: number; count: number; move: (i: number, by: -1 | 1) => void; remove: () => void }) {
  const { what, i, count, move, remove } = props
  return (
    <div className="adm-actions" style={{ gap: 8 }}>
      <button className="btn btn-secondary adm-btn-sm" type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${what} ${i + 1} up`}>
        Up
      </button>
      <button
        className="btn btn-secondary adm-btn-sm"
        type="button"
        onClick={() => move(i, 1)}
        disabled={i === count - 1}
        aria-label={`Move ${what} ${i + 1} down`}
      >
        Down
      </button>
      <button className="btn btn-secondary adm-btn-sm" type="button" onClick={remove} aria-label={`Remove ${what} ${i + 1}`}>
        Remove
      </button>
    </div>
  )
}

/** A fieldset for one list, with the list-level 422 message and an "Add" button. */
export function ListBox(props: {
  name: string
  legend: string
  hint: string
  error?: string
  count: number
  max: number
  addLabel: string
  onAdd: () => void
  children: ReactNode
}) {
  const { name, legend, hint, error, count, max, addLabel, onAdd, children } = props
  return (
    <fieldset id={cpId(name)} className={error ? 'field err' : 'field'} style={{ border: 0, padding: 0, margin: '0 0 24px', minWidth: 0 }}>
      <legend className="legend">{legend}</legend>
      <p className="hint" style={{ marginTop: 0 }}>
        {hint} Up to {max}. Saving replaces the whole list.
      </p>
      <input type="hidden" name={countName(name)} value={count} />
      {error && <p className="err-msg">{error}</p>}
      {count === 0 && <p style={{ margin: '0 0 8px' }}>None yet.</p>}
      {children}
      <button className="btn btn-secondary adm-btn-sm" type="button" onClick={onAdd} disabled={count >= max}>
        {addLabel}
      </button>
    </fieldset>
  )
}

/** A controlled input inside a list row. */
export function RowInput(props: {
  label: string
  id: string
  name: string
  value: string
  error?: string
  hint?: string
  maxLength?: number
  numeric?: boolean
  type?: 'text' | 'date'
  onChange: (value: string) => void
}) {
  const { label, id, name, value, error, hint, maxLength, numeric, type = 'text', onChange } = props
  return (
    <div className={error ? 'field err' : 'field'}>
      <label htmlFor={id}>{label}</label>
      <input
        className="input"
        id={id}
        name={name}
        type={type}
        value={value}
        maxLength={maxLength}
        inputMode={numeric ? 'numeric' : undefined}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined}
      />
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="err-msg" id={`${id}-err`}>
          {error}
        </p>
      )}
    </div>
  )
}

/** A source of a page as the admin API returns it. */
export type PageSource = { sourceId: string; title: string; checkedAt: string }
type SourceDraft = { sourceId: string; checkedAt: string; title?: string }

/** The page's sources in order, each with the date it was checked. */
export function SourceRows({ saved, options, errors, max }: { saved: PageSource[]; options: Opt[]; errors: Record<string, string>; max: number }) {
  const list = useRows<SourceDraft>(saved.map((s) => ({ sourceId: s.sourceId, checkedAt: s.checkedAt.slice(0, 10), title: s.title })))
  const name = 'sources'
  return (
    <ListBox
      name={name}
      legend="Sources"
      hint="The official documents this page was checked against. Add a document under Sources first if it is not in the list."
      error={errors[name]}
      count={list.rows.length}
      max={max}
      addLabel="Add a source"
      onAdd={() => list.add({ sourceId: '', checkedAt: today() })}
    >
      {list.rows.map((r, i) => {
        const p = `${name}.${i}`
        const v = r.value
        const known = options.some((o) => o.value === v.sourceId)
        const selectId = cpId(`source-${r.key}`)
        const dateId = cpId(`source-${r.key}-checked`)
        return (
          <div key={r.key} className="adm-card" style={{ maxWidth: 'none', marginBottom: 12, padding: 16 }}>
            <div className={errors[`${p}.sourceId`] ? 'field err' : 'field'}>
              <label htmlFor={selectId}>Source {i + 1}</label>
              <select
                className="select"
                id={selectId}
                name={`${p}.sourceId`}
                value={v.sourceId}
                data-reset-to={v.sourceId}
                onChange={(e) => list.set(r.key, { ...v, sourceId: e.target.value })}
                aria-invalid={errors[`${p}.sourceId`] ? true : undefined}
              >
                <option value="">Choose…</option>
                {!known && v.sourceId && <option value={v.sourceId}>{v.title ?? v.sourceId}</option>}
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              {errors[`${p}.sourceId`] && <p className="err-msg">{errors[`${p}.sourceId`]}</p>}
            </div>
            <div className={errors[`${p}.checkedAt`] ? 'field err' : 'field'}>
              <label htmlFor={dateId}>Checked on</label>
              <input
                className="input"
                id={dateId}
                name={`${p}.checkedAt`}
                type="date"
                max={today()}
                value={v.checkedAt}
                onChange={(e) => list.set(r.key, { ...v, checkedAt: e.target.value })}
                aria-invalid={errors[`${p}.checkedAt`] ? true : undefined}
              />
              {v.checkedAt && <p className="hint">{showDate(v.checkedAt)}.</p>}
              {errors[`${p}.checkedAt`] && <p className="err-msg">{errors[`${p}.checkedAt`]}</p>}
            </div>
            <RowControls what="source" i={i} count={list.rows.length} move={list.move} remove={() => list.remove(r.key)} />
          </div>
        )
      })}
    </ListBox>
  )
}
