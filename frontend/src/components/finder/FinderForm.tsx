import { useState, type FormEvent, type ReactNode } from 'react'
import { Form, useNavigate } from 'react-router'
import { Icon } from '../Icon'
import { CATEGORIES, type Category } from '../rank/labels'
import { BUDGETS, checkQuery, finderHref, PATH, TYPES, type FieldErrors, type FinderQuery, type StateOption } from './finder'

/** The Finder's form. Sent by GET, so the search is in the address and can be shared. */
export function FinderForm(props: { query: FinderQuery; states: StateOption[]; errors: FieldErrors; busy: boolean }) {
  const { query, states, busy } = props
  const navigate = useNavigate()
  const [by, setBy] = useState(query.by)
  const [errors, setErrors] = useState(props.errors)

  // Without JavaScript the browser sends the form as it is and the loader does the same checks.
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const text = (k: string) => String(data.get(k) ?? '').trim()
    const types = data.getAll('type')
    const next: FinderQuery = {
      by,
      value: text('score'),
      category: text('category') as Category,
      pwd: data.get('pwd') === '1',
      state: text('state'),
      budget: text('budget'),
      types: TYPES.filter((t) => types.includes(t.value)).map((t) => t.value),
      inState: text('in'),
      q: text('q'),
    }
    const found = checkQuery(next)
    setErrors(found)
    const first = found.value ? 'score' : found.state ? 'state' : null
    if (first) (form.elements.namedItem(first) as HTMLElement).focus()
    else navigate(finderHref(next), { preventScrollReset: true })
  }

  return (
    <Form className="visa security" method="get" action={PATH} noValidate onSubmit={onSubmit}>
      <div className="visa-head">
        <h2>Your details</h2>
      </div>
      <fieldset>
        <legend className="legend">I know my</legend>
        <div className="seg">
          {(['score', 'rank'] as const).map((v) => (
            <label key={v}>
              <input
                type="radio"
                name="by"
                value={v}
                checked={by === v}
                onChange={() => {
                  setBy(v)
                  setErrors({ ...errors, value: undefined })
                }}
              />
              <span>{v === 'score' ? 'NEET score' : 'All-India Rank'}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="finder-value" label={by === 'score' ? 'NEET score (out of 720)' : 'All-India Rank (AIR)'} error={errors.value}>
        <input
          className="input big"
          id="finder-value"
          name="score"
          inputMode="numeric"
          autoComplete="off"
          placeholder={by === 'score' ? 'e.g. 585' : 'e.g. 25000'}
          defaultValue={query.value}
          {...describe('finder-value', errors.value)}
        />
      </Field>
      <Field id="finder-cat" label="Category">
        <select className="select" id="finder-cat" name="category" defaultValue={query.category}>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <label className="check">
        <input type="checkbox" name="pwd" value="1" defaultChecked={query.pwd} />
        <span>I have a PwD certificate</span>
      </label>
      <Field id="finder-state" label="Home state" error={errors.state} hint="State-quota seats are mostly for students of that state.">
        <select
          className="select"
          id="finder-state"
          name="state"
          defaultValue={query.state}
          {...describe('finder-state', errors.state, true)}
        >
          <option value="">Choose your state</option>
          {states.map((s) => (
            <option key={s.slug} value={s.slug}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id="finder-budget" label="Total budget, whole course">
        <select className="select" id="finder-budget" name="budget" defaultValue={query.budget}>
          <option value="">Any budget</option>
          {BUDGETS.map((b) => (
            <option key={b.value} value={b.value}>
              {b.label}
            </option>
          ))}
        </select>
      </Field>
      <fieldset>
        <legend className="legend">Type of college</legend>
        <div className="chips">
          {TYPES.map((t) => (
            <label className="chip" key={t.value}>
              <input type="checkbox" name="type" value={t.value} defaultChecked={query.types.includes(t.value)} />
              <span>{t.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="finder-in" label="Where do you want to study?">
        <select className="select" id="finder-in" name="in" defaultValue={query.inState}>
          <option value="">Any state in India</option>
          {states.map((s) => (
            <option key={s.slug} value={s.slug}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id="finder-q"
        label="Or tell us in your own words"
        hint="For example: private in UP under 80 lakh. What you choose above comes first."
      >
        <input
          className="input"
          id="finder-q"
          name="q"
          maxLength={200}
          defaultValue={query.q}
          {...describe('finder-q', undefined, true)}
        />
      </Field>
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
        {busy ? 'Searching…' : 'Find colleges'} <Icon name="arrow" />
      </button>
    </Form>
  )
}

function describe(id: string, error: string | undefined, hint = false) {
  const ids = [hint && `${id}-hint`, error && `${id}-err`].filter(Boolean).join(' ')
  return { 'aria-describedby': ids || undefined, 'aria-invalid': error ? (true as const) : undefined }
}

function Field(props: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  const { id, label, hint, error, children } = props
  return (
    <div className={error ? 'field err' : 'field'}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="err-msg" id={`${id}-err`}>
          <Icon name="alert" size={18} />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}
