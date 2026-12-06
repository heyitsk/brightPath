import { useState, type ReactNode } from 'react'
import { Form, useNavigation } from 'react-router'
import type { Opt } from '../crud/types'
import { showDate, today } from '../crud/util'
import { countName, cpId, LIMITS, MARKDOWN_HINT, sectionOf, type CostRow, type CountryPage, type ListName, type PageSource, type Rule } from './content-body'

export function ContentStatusBadge({ status }: { status: CountryPage['content']['status'] }) {
  return status === 'PUBLISHED' ? <span className="adm-badge on">Published</span> : <span className="adm-badge">Draft</span>
}

/** Text input or textarea with label, hint and 422 message, named by the API field. */
export function ContentField(props: {
  name: string
  label: string
  value: string
  error?: string
  hint?: string
  markdown?: boolean
  rows?: number
  maxLength?: number
  type?: 'text' | 'url' | 'date' | 'number'
  max?: string
  inputMode?: 'numeric'
}) {
  const { name, label, value, error, markdown, rows, maxLength, type = 'text', max, inputMode } = props
  const id = cpId(name)
  const hint = [markdown ? MARKDOWN_HINT : '', props.hint ?? ''].filter(Boolean).join(' ')
  const common = {
    className: 'input',
    id,
    name,
    defaultValue: value,
    maxLength,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined,
  }
  return (
    <div className={error ? 'field err' : 'field'}>
      <label htmlFor={id}>{label}</label>
      {rows ? (
        <textarea {...common} rows={rows} />
      ) : (
        <input {...common} type={type} max={max} inputMode={inputMode} autoComplete="off" />
      )}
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

type Keyed<T> = { key: number; value: T }

/**
 * Rows edited in the browser (add, remove, reorder) and sent as a whole list. Starts again from the
 * stored list when that changes (a save got through); a failed save or another section's save keeps
 * what was typed. Not reset with a `key`: remounting duplicated the page's forms in the DOM.
 */
function useRows<T>(saved: T[]) {
  const toRows = (list: T[]): Keyed<T>[] => list.map((value, key) => ({ key, value }))
  const [rows, setRows] = useState(() => toRows(saved))
  const json = JSON.stringify(saved)
  const [seen, setSeen] = useState(json)
  if (json !== seen) {
    setSeen(json)
    setRows(toRows(saved))
  }
  return {
    rows,
    set: (key: number, value: T) => setRows((rs) => rs.map((r) => (r.key === key ? { key, value } : r))),
    add: (value: T) => setRows((rs) => [...rs, { key: Math.max(-1, ...rs.map((r) => r.key)) + 1, value }]),
    remove: (key: number) => setRows((rs) => rs.filter((r) => r.key !== key)),
    move: (i: number, by: -1 | 1) =>
      setRows((rs) => {
        const out = [...rs]
        ;[out[i], out[i + by]] = [out[i + by], out[i]]
        return out
      }),
  }
}

function RowControls(props: { what: string; i: number; count: number; move: (i: number, by: -1 | 1) => void; remove: () => void }) {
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
function ListBox(props: {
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

/** One line of text per item ("Why students choose it", "Who can apply", "What to be careful about"). */
export function ListEditor(props: {
  name: ListName
  legend: string
  hint: string
  saved: string[]
  max: number
  errors: Record<string, string>
  itemLabel: string
}) {
  const { name, legend, hint, saved, max, errors, itemLabel } = props
  const list = useRows(saved)
  return (
    <ListBox
      name={name}
      legend={legend}
      hint={hint}
      error={errors[name]}
      count={list.rows.length}
      max={max}
      addLabel={`Add ${itemLabel}`}
      onAdd={() => list.add('')}
    >
      {list.rows.map((r, i) => {
        const field = `${name}.${i}`
        const id = cpId(`${name}-${r.key}`)
        return (
          <div key={r.key} className={errors[field] ? 'field err' : 'field'} style={{ marginBottom: 12 }}>
            <label htmlFor={id}>
              {itemLabel[0].toUpperCase() + itemLabel.slice(1)} {i + 1}
            </label>
            <input
              className="input"
              id={id}
              name={field}
              value={r.value}
              maxLength={LIMITS.line}
              onChange={(e) => list.set(r.key, e.target.value)}
              aria-invalid={errors[field] ? true : undefined}
            />
            {errors[field] && <p className="err-msg">{errors[field]}</p>}
            <div style={{ marginTop: 8 }}>
              <RowControls what={itemLabel} i={i} count={list.rows.length} move={list.move} remove={() => list.remove(r.key)} />
            </div>
          </div>
        )
      })}
    </ListBox>
  )
}

/** The NMC 2021 rules: a bold part and the rest of the sentence. */
export function RuleRows({ saved, errors }: { saved: Rule[]; errors: Record<string, string> }) {
  const list = useRows(saved)
  const name = 'recognitionRules'
  return (
    <ListBox
      name={name}
      legend="Recognition rules"
      hint={`The NMC 2021 rules in the page's own words. The bold part comes first, e.g. "54 months" + "of study, in English".`}
      error={errors[name]}
      count={list.rows.length}
      max={LIMITS.rules}
      addLabel="Add a rule"
      onAdd={() => list.add({ strong: '', rest: '' })}
    >
      {list.rows.map((r, i) => {
        const p = `${name}.${i}`
        return (
          <div key={r.key} className="adm-card" style={{ maxWidth: 'none', marginBottom: 12, padding: 16 }}>
            <RowInput label={`Rule ${i + 1}: bold part`} id={cpId(`rule-${r.key}-strong`)} name={`${p}.strong`} value={r.value.strong} maxLength={LIMITS.ruleStrong} error={errors[`${p}.strong`]} onChange={(v) => list.set(r.key, { ...r.value, strong: v })} />
            <RowInput label="The rest" id={cpId(`rule-${r.key}-rest`)} name={`${p}.rest`} value={r.value.rest} maxLength={LIMITS.line} error={errors[`${p}.rest`]} onChange={(v) => list.set(r.key, { ...r.value, rest: v })} />
            <RowControls what="rule" i={i} count={list.rows.length} move={list.move} remove={() => list.remove(r.key)} />
          </div>
        )
      })}
    </ListBox>
  )
}

type CostDraft = { label: string; yMin: string; yMax: string; cMin: string; cMax: string }
const costDraft = (r: CostRow): CostDraft => ({
  label: r.label,
  yMin: String(r.perYearInr.min),
  yMax: String(r.perYearInr.max),
  cMin: String(r.wholeCourseInr.min),
  cMax: String(r.wholeCourseInr.max),
})

/** The cost table: a label and two ranges in whole rupees (from = to shows one figure). */
export function CostRows({ saved, errors }: { saved: CostRow[]; errors: Record<string, string> }) {
  const list = useRows(saved.map(costDraft))
  const name = 'costRows'
  return (
    <ListBox
      name={name}
      legend="Cost table"
      hint='Whole rupees. For a single figure fill in "from" only.'
      error={errors[name]}
      count={list.rows.length}
      max={LIMITS.costRows}
      addLabel="Add a cost row"
      onAdd={() => list.add({ label: '', yMin: '', yMax: '', cMin: '', cMax: '' })}
    >
      {list.rows.map((r, i) => {
        const p = `${name}.${i}`
        const v = r.value
        const set = (part: keyof CostDraft) => (text: string) => list.set(r.key, { ...v, [part]: text })
        const money = (label: string, part: keyof CostDraft, field: string) => (
          <RowInput label={label} id={cpId(`cost-${r.key}-${part}`)} name={field} value={v[part]} error={errors[field]} onChange={set(part)} numeric />
        )
        return (
          <div key={r.key} className="adm-card" style={{ maxWidth: 'none', marginBottom: 12, padding: 16 }}>
            <RowInput label={`Row ${i + 1}: what it is`} id={cpId(`cost-${r.key}-label`)} name={`${p}.label`} value={v.label} maxLength={LIMITS.costLabel} error={errors[`${p}.label`]} onChange={set('label')} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0 12px' }}>
              {money('Per year, from (₹)', 'yMin', `${p}.perYearInr.min`)}
              {money('Per year, to (₹)', 'yMax', `${p}.perYearInr.max`)}
              {money('Whole course, from (₹)', 'cMin', `${p}.wholeCourseInr.min`)}
              {money('Whole course, to (₹)', 'cMax', `${p}.wholeCourseInr.max`)}
            </div>
            <RowControls what="cost row" i={i} count={list.rows.length} move={list.move} remove={() => list.remove(r.key)} />
          </div>
        )
      })}
    </ListBox>
  )
}

type SourceDraft = { sourceId: string; checkedAt: string; title?: string }

/** The page's sources in order, each with the date it was checked. */
export function SourceRows({ saved, options, errors }: { saved: PageSource[]; options: Opt[]; errors: Record<string, string> }) {
  const list = useRows<SourceDraft>(saved.map((s) => ({ sourceId: s.sourceId, checkedAt: s.checkedAt.slice(0, 10), title: s.title })))
  const name = 'sources'
  return (
    <ListBox
      name={name}
      legend="Sources"
      hint="The official documents this page was checked against. Add a document under Sources first if it is not in the list."
      error={errors[name]}
      count={list.rows.length}
      max={LIMITS.sources}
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

function RowInput(props: {
  label: string
  id: string
  name: string
  value: string
  error?: string
  maxLength?: number
  numeric?: boolean
  onChange: (value: string) => void
}) {
  const { label, id, name, value, error, maxLength, numeric, onChange } = props
  return (
    <div className={error ? 'field err' : 'field'}>
      <label htmlFor={id}>{label}</label>
      <input
        className="input"
        id={id}
        name={name}
        value={value}
        maxLength={maxLength}
        inputMode={numeric ? 'numeric' : undefined}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
      />
      {error && (
        <p className="err-msg" id={`${id}-err`}>
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * "Ready to publish": what `missing[]` says publishing still needs (each linked to its field), and
 * the Publish / Unpublish button. The result of either is a toast; a refused publish is explained by
 * this checklist, not by a second list.
 */
export function PublishPanel(props: { page: CountryPage; readOnly: boolean }) {
  const { page, readOnly } = props
  const busy = useNavigation().state !== 'idle'
  const { content, missing, country } = page
  const published = content.status === 'PUBLISHED'
  return (
    <Form method="post" preventScrollReset>
      {missing.length === 0 ? (
        <p className="callout" role="status">
          Every required detail is filled in.{published ? '' : ' This page can be published.'}
        </p>
      ) : (
        <div className="callout">
          <h3>Still missing ({missing.length}) before it can be published</h3>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {missing.map((m) => (
              <li key={`${m.field}|${m.message}`}>
                {sectionOf(m.field) ? <a href={`#${cpId(m.field === 'typicalFeeRange' ? 'typicalFeeMinInr' : m.field.split('.')[0])}`}>{m.message}</a> : m.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {country.status !== 'LIVE' && (
        <p className="hint">
          {country.name} is Coming soon, so the page stays off the site even when published. It shows once the country is
          set to Live under Country details.
        </p>
      )}
      {!readOnly && (
        <>
          <div className="adm-actions" style={{ marginTop: 16 }}>
            {published ? (
              <button className="btn btn-secondary" type="submit" name="intent" value="unpublish" disabled={busy}>
                Unpublish
              </button>
            ) : (
              <button className="btn btn-primary" type="submit" name="intent" value="publish" disabled={busy}>
                Publish
              </button>
            )}
          </div>
          {published && (
            <p className="hint">
              A published page can&apos;t be saved with a required detail removed. To do that, unpublish it first.
            </p>
          )}
        </>
      )}
    </Form>
  )
}
