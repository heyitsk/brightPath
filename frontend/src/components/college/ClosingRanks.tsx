import { useEffect, useRef, type FormEvent } from 'react'
import { Form, Link, useSubmit } from 'react-router'
import type { ClosingRanks as Ranks, ClosingRanksQuery } from '../../data/colleges'
import { Estimate } from '../shared/Estimate'
import { checkedOn, formatNumber } from '../shared/format'
import { CATEGORIES, CATEGORY_LABEL, QUOTAS, QUOTA_LABEL, quotaText, ROUND_LABEL, ROUNDS, type Round } from './closing-rank-labels'
import { resetForm } from '../shared/reset-form'

type Row = Ranks['rows'][number]
type Group = { key: string; title: string; rounds: Round[]; categories: string[]; rows: Row[] }

const ANCHOR = 'closing-ranks'

/**
 * One table per counselling body, quota and PwD: a row per category as the list names it, a
 * column per round. The design's grid (v3 07-college-india).
 */
function groupRows(rows: Row[]): Group[] {
  const groups = new Map<string, Group>()
  for (const r of rows) {
    const key = [r.counsellingBody.code, r.quota, r.quotaLabel ?? '', r.isPwd ? 'pwd' : ''].join('|')
    let g = groups.get(key)
    if (!g) {
      const title = [r.counsellingBody.name, quotaText(r.quota, r.quotaLabel), r.isPwd ? 'PwD seats' : null].filter(Boolean).join(' · ')
      g = { key, title, rounds: [], categories: [], rows: [] }
      groups.set(key, g)
    }
    g.rows.push(r)
    if (!g.categories.includes(r.categoryLabel)) g.categories.push(r.categoryLabel)
    if (!g.rounds.includes(r.round)) g.rounds.push(r.round)
  }
  for (const g of groups.values()) g.rounds.sort((a, b) => ROUNDS.indexOf(a) - ROUNDS.indexOf(b))
  return [...groups.values()]
}

/** Each source of a group once, with its oldest check date (the most cautious one). */
function groupSources(rows: Row[]) {
  const out = new Map<string, { title: string; url: string | null; checkedAt: string }>()
  for (const r of rows) {
    const key = `${r.source.url ?? ''}|${r.source.title}`
    const seen = out.get(key)
    if (!seen || r.checkedAt < seen.checkedAt) out.set(key, { ...r.source, checkedAt: r.checkedAt })
  }
  return [...out.values()]
}

/** Only the filters that are set, so the address stays short. */
function cleanQuery(form: HTMLFormElement): URLSearchParams {
  const out = new URLSearchParams()
  for (const [k, v] of new FormData(form)) if (typeof v === 'string' && v !== '') out.set(k, v)
  return out
}

export function ClosingRanks({ ranks, filters }: { ranks: Ranks; filters: ClosingRanksQuery }) {
  const submit = useSubmit()
  // Show the filters the table was loaded with (e.g. after "Clear filters"): resetForm() shows each
  // control's new default, dropdowns included. Not done with a `key`: remounting duplicated forms in the DOM.
  const formRef = useRef<HTMLFormElement>(null)
  const applied = JSON.stringify(filters)
  useEffect(() => {
    resetForm(formRef.current)
  }, [applied])
  const send = (form: HTMLFormElement) => submit(cleanQuery(form), { method: 'get', preventScrollReset: true })
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    send(e.currentTarget)
  }
  const year = String(filters.year ?? '')
  const narrowed = Boolean(filters.quota || filters.category || filters.round || filters.pwd !== undefined)
  const groups = groupRows(ranks.rows)
  const clear = `?year=${encodeURIComponent(year)}#${ANCHOR}`

  return (
    <section aria-labelledby={ANCHOR}>
      <h2 id={ANCHOR} style={{ marginTop: 0 }}>
        Past closing ranks
      </h2>
      <p>{ranks.definition}</p>

      <Form method="get" ref={formRef} preventScrollReset onSubmit={onSubmit} onChange={(e) => send(e.currentTarget)}>
        {ranks.years.length > 1 ? (
          <div className="seg" role="radiogroup" aria-label="Counselling year" style={{ margin: '12px 0', maxWidth: 480 }}>
            {ranks.years.map((y) => (
              <label key={String(y)}>
                <input type="radio" name="year" value={String(y)} defaultChecked={String(y) === year} />
                <span>{String(y)}</span>
              </label>
            ))}
          </div>
        ) : (
          <input type="hidden" name="year" value={year} />
        )}
        <div className="filters">
          <select className="select" name="quota" aria-label="Quota" defaultValue={filters.quota ?? ''} data-reset-to={filters.quota ?? ''}>
            <option value="">All quotas</option>
            {QUOTAS.map((q) => (
              <option key={q} value={q}>
                {QUOTA_LABEL[q]}
              </option>
            ))}
          </select>
          <select className="select" name="category" aria-label="Category" defaultValue={filters.category ?? ''} data-reset-to={filters.category ?? ''}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
          <select className="select" name="round" aria-label="Round" defaultValue={filters.round ?? ''} data-reset-to={filters.round ?? ''}>
            <option value="">All rounds</option>
            {ROUNDS.map((r) => (
              <option key={r} value={r}>
                {ROUND_LABEL[r]}
              </option>
            ))}
          </select>
          <select
            className="select"
            name="pwd"
            aria-label="PwD seats"
            defaultValue={filters.pwd === undefined ? '' : String(filters.pwd)}
            data-reset-to={filters.pwd === undefined ? '' : String(filters.pwd)}
          >
            <option value="">PwD and other seats</option>
            <option value="true">PwD seats only</option>
            <option value="false">Other seats only</option>
          </select>
          <noscript>
            <button className="btn btn-secondary" type="submit">
              Show
            </button>
          </noscript>
          {narrowed && (
            <Link className="btn btn-secondary" to={clear} preventScrollReset>
              Clear filters
            </Link>
          )}
        </div>
      </Form>

      {groups.length === 0 ? (
        <p>
          No closing ranks match these filters.{' '}
          {narrowed && (
            <Link to={clear} preventScrollReset>
              Clear filters
            </Link>
          )}
        </p>
      ) : (
        groups.map((g) => <GroupTable key={g.key} group={g} />)
      )}
      <Estimate lead="Past ranks don't promise a seat." text={ranks.meta.disclaimer.text} style={{ marginTop: 14 }} />
    </section>
  )
}

function GroupTable({ group }: { group: Group }) {
  const cell = (category: string, round: Round) =>
    group.rows.find((r) => r.categoryLabel === category && r.round === round)
  const sources = groupSources(group.rows)
  return (
    <>
      <h3>{group.title}</h3>
      <div className="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Category</th>
              {group.rounds.map((r) => (
                <th key={r} className="r">
                  {ROUND_LABEL[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {group.categories.map((c) => (
              <tr key={c}>
                <td>{c}</td>
                {group.rounds.map((r) => {
                  const row = cell(c, r)
                  return (
                    <td key={r} className="r">
                      {row ? formatNumber(Number(row.closingRank)) : '–'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          <caption>
            {sources.map((s, i) => (
              <span key={`${s.url ?? ''}|${s.title}`}>
                {i > 0 && ' '}
                Source:{' '}
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noreferrer noopener">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
                , {checkedOn(s.checkedAt)}.
              </span>
            ))}
          </caption>
        </table>
      </div>
    </>
  )
}
