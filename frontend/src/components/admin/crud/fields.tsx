import { useState } from 'react'
import type { FieldDef, Opt } from './types'
import { showDate, today } from './util'

function Label({ f, id }: { f: FieldDef; id: string }) {
  return (
    <label htmlFor={id}>
      {f.label}
      {f.required && (
        <abbr title="required" style={{ textDecoration: 'none' }}>
          {' *'}
        </abbr>
      )}
    </label>
  )
}

function Notes({ id, f, error, extra }: { id: string; f: FieldDef; error?: string; extra?: string }) {
  const hint = [f.hint, extra].filter(Boolean).join(' ')
  return (
    <>
      {hint && <p className="hint">{hint}</p>}
      {error && (
        <p className="err-msg" id={`${id}-err`}>
          {error}
        </p>
      )}
    </>
  )
}

/** One form control with its label, required mark, hint and field error. */
export function FieldInput(props: {
  f: FieldDef
  value: string | boolean
  error?: string
  options?: Opt[]
  locked?: boolean
  /** DOM id when one page shows the same field twice (default: the field name). */
  id?: string
}) {
  const { f, value, error, options, locked } = props
  const id = props.id ?? f.name
  const common = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-err` : undefined,
  }
  const cls = error ? 'field err' : 'field'

  if (locked) {
    const shown =
      f.kind === 'select' ? (options?.find((o) => o.value === value)?.label ?? String(value)) : String(value)
    return (
      <div className="field">
        <label htmlFor={id}>{f.label}</label>
        <input className="input" id={id} value={shown} readOnly />
        <p className="hint">Fixed after creation.</p>
      </div>
    )
  }
  if (f.kind === 'checkbox') {
    return (
      <div className={cls}>
        <label className="check" htmlFor={id}>
          <input type="checkbox" name={f.name} defaultChecked={value === true} {...common} />
          <span>{f.label}</span>
        </label>
        <Notes id={id} f={f} error={error} />
      </div>
    )
  }
  if (f.kind === 'select') {
    return (
      <div className={cls}>
        <Label f={f} id={id} />
        {/* data-reset-to: see resetForm(); a select's default is not updated after the first render. */}
        <select className="select" name={f.name} defaultValue={String(value)} data-reset-to={String(value)} required={f.required} {...common}>
          {(!f.required || value === '') && <option value="">{f.emptyLabel ?? (f.required ? 'Choose…' : 'None')}</option>}
          {(options ?? []).map((o) => (
            <option key={o.value} value={o.value} disabled={f.disabledOptions?.includes(o.value)}>
              {o.label}
              {f.disabledOptions?.includes(o.value) ? ' (not available yet)' : ''}
            </option>
          ))}
        </select>
        <Notes id={id} f={f} error={error} />
      </div>
    )
  }
  if (f.kind === 'textarea') {
    return (
      <div className={cls}>
        <Label f={f} id={id} />
        <textarea
          className="input"
          name={f.name}
          rows={4}
          defaultValue={String(value)}
          required={f.required}
          maxLength={f.maxLength}
          {...common}
        />
        <Notes id={id} f={f} error={error} />
      </div>
    )
  }
  if (f.kind === 'date') return <DateField id={id} f={f} value={String(value)} error={error} />
  return (
    <div className={cls}>
      <Label f={f} id={id} />
      <input
        className="input"
        name={f.name}
        type={f.kind === 'number' ? 'number' : f.name === 'url' ? 'url' : 'text'}
        inputMode={f.kind === 'number' ? (f.step != null && f.step < 1 ? 'decimal' : 'numeric') : undefined}
        defaultValue={String(value)}
        required={f.required}
        maxLength={f.maxLength}
        min={f.min}
        max={f.max}
        step={f.step}
        {...common}
      />
      <Notes id={id} f={f} error={error} />
    </div>
  )
}

/** Date input; the chosen date is also spelled out as "12 Oct 2026" under it. */
function DateField({ id, f, value, error }: { id: string; f: FieldDef; value: string; error?: string }) {
  const [picked, setPicked] = useState(value)
  // Follow a new saved value (the form is not remounted after a save).
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setPicked(value)
  }
  return (
    <div className={error ? 'field err' : 'field'}>
      <Label f={f} id={id} />
      <input
        className="input"
        id={id}
        name={f.name}
        type="date"
        value={picked}
        onChange={(e) => setPicked(e.target.value)}
        required={f.required}
        max={f.noFuture ? today() : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
      />
      <Notes id={id} f={f} error={error} extra={picked ? `${showDate(picked)}.` : undefined} />
    </div>
  )
}
