import { useEffect, useRef, useState } from 'react'
import { Form, useNavigation } from 'react-router'
import type { ApiFailure } from '../../../api/errors'
import { quotaText, ROUND_LABEL } from '../../college/closing-rank-labels'
import { formatNumber } from '../../shared/format'
import { FormError } from '../AdminFormError'
import { FieldInput } from '../crud/fields'
import { initialValue } from '../crud/form-data'
import type { Opt } from '../crud/types'
import { showDate } from '../crud/util'
import { Messages } from '../neet/common'
import { Flash } from '../staff/common'
import { asRow, CHECKED_FIELD, RANK_FIELDS, type ClosingRank, type RankList, type SourceMode } from './closing-ranks'

/** What the last closing-rank action left behind; `rankId` says which row it was about. */
export type RankDone = { intent: 'rank-add' | 'rank-update' | 'rank-delete'; message: string; warnings?: string[]; rankId?: string }
/** `duplicateId`: the existing row a 409 (duplicate) points at. */
export type RankFailed = ApiFailure & { intent: 'rank-add' | 'rank-update' | 'rank-delete'; rankId?: string; duplicateId?: string }

const ALL = 'all'

/**
 * The closing ranks of an Indian college: a table filtered by year, one row edited at a time under
 * the table, a confirm step before deleting, and an "Add" form. Read-only for counsellors.
 */
export function ClosingRankEditor(props: {
  ranks: RankList
  bodies: Opt[]
  sources: Opt[]
  done?: RankDone
  failure?: RankFailed
  readOnly: boolean
}) {
  const { ranks, bodies, sources, done, failure, readOnly } = props
  const busy = useNavigation().state !== 'idle'
  const years = ranks.years.map(String)
  const [year, setYear] = useState<string>(years[0] ?? ALL)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmFor, setConfirmFor] = useState<string | null>(null)

  // A new result: close the edit form or the delete step it was about. Once per result.
  const [seenDone, setSeenDone] = useState(done)
  if (done !== seenDone) {
    setSeenDone(done)
    if (done) {
      setConfirmFor(null)
      if (done.intent !== 'rank-add') setEditingId(null)
    }
  }
  // A duplicate (409): show the year of the row it clashes with, so its highlight is in view. Once per result.
  const duplicate = failure?.duplicateId ? ranks.items.find((r) => r.id === failure.duplicateId) : undefined
  const [seenFailure, setSeenFailure] = useState(failure)
  if (failure !== seenFailure) {
    setSeenFailure(failure)
    if (duplicate && year !== ALL) setYear(String(Number(duplicate.year)))
  }
  // The year just added or edited might be outside the chosen year.
  const shownYear = year === ALL || years.includes(year) ? year : (years[0] ?? ALL)
  const rows = shownYear === ALL ? ranks.items : ranks.items.filter((r) => String(Number(r.year)) === shownYear)
  const editing = ranks.items.find((r) => r.id === editingId)
  const deleteFailed = failure?.intent === 'rank-delete' ? failure : undefined

  return (
    <>
      {readOnly && <p className="hint">Your role can see closing ranks but not change them.</p>}
      {/* The result sits here, above the table: the forms keep the page where it is (preventScrollReset). */}
      {done && (
        <div style={{ display: 'grid', gap: 16, marginBottom: 16 }}>
          <Flash>{done.message}</Flash>
          {done.warnings && done.warnings.length > 0 && (
            <Messages title="Saved, but worth a second look" items={done.warnings} />
          )}
        </div>
      )}

      {ranks.items.length === 0 ? (
        <p>No closing ranks yet.</p>
      ) : (
        <>
          <div className="adm-filters" style={{ marginTop: 0, marginBottom: 16 }}>
            <div className="field">
              <label htmlFor="ranks-year">Year</label>
              <select className="select" id="ranks-year" value={shownYear} onChange={(e) => setYear(e.target.value)}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
                <option value={ALL}>All years</option>
              </select>
            </div>
            <p className="hint" style={{ margin: 0 }}>
              {formatNumber(rows.length)} of {formatNumber(ranks.items.length)} rows shown.
            </p>
          </div>
          <div className="tbl-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Year</th>
                  <th>Body</th>
                  <th>Quota</th>
                  <th>Category</th>
                  <th>PwD</th>
                  <th>Round</th>
                  <th className="r">Closing rank</th>
                  <th className="hide-sm">Source</th>
                  {!readOnly && (
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <RankRow
                    key={r.id}
                    row={r}
                    readOnly={readOnly}
                    busy={busy}
                    editing={r.id === editingId}
                    confirming={r.id === confirmFor}
                    duplicate={r.id === duplicate?.id}
                    deleteError={deleteFailed?.rankId === r.id ? deleteFailed.formError : undefined}
                    onEdit={() => {
                      setConfirmFor(null)
                      setEditingId(r.id)
                    }}
                    onDelete={() => setConfirmFor(r.id)}
                    onCancelDelete={() => setConfirmFor(null)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!readOnly && editing && (
        <section className="adm-card" style={{ maxWidth: 'none', marginBottom: 24 }}>
          <h3 style={{ marginTop: 0 }}>
            Edit: {String(Number(editing.year))}, {editing.counsellingBody.code}, {quotaText(editing.quota, editing.quotaLabel)},{' '}
            {editing.categoryLabel}, {ROUND_LABEL[editing.round]}
          </h3>
          <RankForm
            idPrefix={`rank-${editing.id}`}
            intent="rank-update"
            row={editing}
            bodies={bodies}
            sources={sources}
            failure={failure?.intent === 'rank-update' && failure.rankId === editing.id ? failure : undefined}
            duplicateShown={Boolean(duplicate)}
            onCancel={() => setEditingId(null)}
            resetOn={`${editing.id}|${editing.updatedAt}`}
          />
        </section>
      )}

      {!readOnly && (
        <>
          <h3>Add a closing rank</h3>
          <RankForm
            idPrefix="rank-new"
            intent="rank-add"
            bodies={bodies}
            sources={sources}
            failure={failure?.intent === 'rank-add' ? failure : undefined}
            duplicateShown={Boolean(duplicate)}
            resetOn={JSON.stringify(ranks.items.map((r) => r.id))}
          />
        </>
      )}
    </>
  )
}

function RankRow(props: {
  row: ClosingRank
  readOnly: boolean
  busy: boolean
  editing: boolean
  confirming: boolean
  /** The row a duplicate (409) clashed with. */
  duplicate: boolean
  deleteError?: string
  onEdit: () => void
  onDelete: () => void
  onCancelDelete: () => void
}) {
  const { row: r, readOnly, busy, editing, confirming, duplicate, deleteError, onEdit, onDelete, onCancelDelete } = props
  return (
    <tr style={duplicate ? { outline: '2px solid var(--red)', outlineOffset: -2 } : undefined}>
      <td>
        {String(Number(r.year))}
        {duplicate && (
          <div>
            <span className="adm-badge off">Already exists</span>
          </div>
        )}
      </td>
      <td title={r.counsellingBody.name}>{r.counsellingBody.code}</td>
      <td>{quotaText(r.quota, r.quotaLabel)}</td>
      <td>
        {r.categoryLabel}
        {r.category === null && <div className="hint" style={{ margin: 0 }}>Not national</div>}
      </td>
      <td>{r.isPwd ? 'Yes' : 'No'}</td>
      <td>{ROUND_LABEL[r.round]}</td>
      <td className="r">{formatNumber(Number(r.closingRank))}</td>
      <td className="hide-sm">
        {r.source.url ? (
          <a href={r.source.url} target="_blank" rel="noreferrer noopener">
            {r.source.title}
          </a>
        ) : (
          r.source.title
        )}
        <div className="hint" style={{ margin: 0 }}>
          Checked {showDate(r.checkedAt)}
        </div>
      </td>
      {!readOnly && (
        <td style={{ verticalAlign: 'top', minWidth: 200 }}>
          {confirming ? (
            <Form method="post" preventScrollReset>
              <input type="hidden" name="rankId" value={r.id} />
              <FormError message={deleteError} />
              <p style={{ margin: '0 0 8px' }}>
                <strong>Delete this row?</strong> This cannot be undone.
              </p>
              <div className="adm-actions">
                <button className="btn btn-primary" type="submit" name="intent" value="rank-delete" disabled={busy}>
                  Yes, delete
                </button>
                <button className="btn btn-secondary" type="button" onClick={onCancelDelete} disabled={busy}>
                  Cancel
                </button>
              </div>
            </Form>
          ) : (
            <div className="adm-actions">
              <button className="btn btn-secondary" type="button" onClick={onEdit} disabled={editing}>
                {editing ? 'Editing below' : 'Edit'}
              </button>
              <button className="btn btn-secondary" type="button" onClick={onDelete}>
                Delete…
              </button>
            </div>
          )}
        </td>
      )}
    </tr>
  )
}

/** Add or edit one row. Field ids carry `idPrefix`, as the page can show both forms at once. */
function RankForm(props: {
  idPrefix: string
  intent: 'rank-add' | 'rank-update'
  row?: ClosingRank
  bodies: Opt[]
  sources: Opt[]
  failure?: RankFailed
  /** The row a duplicate clashed with is highlighted in the table. */
  duplicateShown: boolean
  onCancel?: () => void
  /** The form starts again from `row` (or empty) when this changes: a row was saved, or another row is edited. */
  resetOn?: string
}) {
  const { idPrefix, intent, row, bodies, sources, failure, duplicateShown, onCancel, resetOn } = props
  const busy = useNavigation().state !== 'idle'
  const errors = failure?.fieldErrors ?? {}
  const formRef = useRef<HTMLFormElement>(null)
  const [mode, setMode] = useState<SourceMode>('existing')

  // Start again after a save or when another row is chosen: React has already moved each input's
  // default to the new value, so reset() shows it. Not done with a `key`: remounting duplicated forms
  // in the DOM. Failed saves leave `resetOn` unchanged, so what was typed is kept.
  const [seenReset, setSeenReset] = useState(resetOn)
  if (resetOn !== seenReset) {
    setSeenReset(resetOn)
    setMode('existing')
  }
  useEffect(() => {
    formRef.current?.reset()
  }, [resetOn])

  const id = (name: string) => `${idPrefix}-${name}`
  const value = (f: (typeof RANK_FIELDS)[number]) => initialValue(f, row ? asRow(row) : undefined)

  return (
    <Form method="post" className="adm-form" ref={formRef} preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      {row && <input type="hidden" name="rankId" value={row.id} />}
      <FormError message={failure?.formError} />
      {failure?.duplicateId && duplicateShown && <p className="hint">That row is highlighted in the table above.</p>}
      <p className="hint">
        Fields marked <strong>*</strong> are required.{row ? ' Only what you change is saved.' : ''}
      </p>
      {RANK_FIELDS.map((f) => (
        <FieldInput
          key={f.name}
          id={id(f.name)}
          f={f}
          value={value(f)}
          error={errors[f.name]}
          options={f.lookup === 'bodies' ? bodies : f.options}
        />
      ))}

      <fieldset className={errors.sourceId || errors.sourceUrl ? 'field err' : 'field'} style={{ border: 0, padding: 0, margin: '0 0 16px' }}>
        <legend className="legend">
          Source<abbr title="required" style={{ textDecoration: 'none' }}>{' *'}</abbr>
        </legend>
        <label className="check">
          <input type="radio" name="sourceMode" value="existing" defaultChecked onChange={() => setMode('existing')} />
          <span>Pick an existing source</span>
        </label>
        <label className="check">
          <input type="radio" name="sourceMode" value="new" defaultChecked={false} onChange={() => setMode('new')} />
          <span>Add a new source</span>
        </label>
        {mode === 'existing' ? (
          <div className={errors.sourceId ? 'field err' : 'field'} style={{ marginTop: 8 }}>
            <label htmlFor={id('sourceId')}>Official list</label>
            <select
              className="select"
              id={id('sourceId')}
              name="sourceId"
              defaultValue={row?.source.id ?? ''}
              aria-invalid={errors.sourceId ? true : undefined}
            >
              <option value="">Choose…</option>
              {sources.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {errors.sourceId && <p className="err-msg">{errors.sourceId}</p>}
          </div>
        ) : (
          <>
            <div className={errors.sourceUrl ? 'field err' : 'field'} style={{ marginTop: 8 }}>
              <label htmlFor={id('sourceUrl')}>Web address of the official list</label>
              <input
                className="input"
                id={id('sourceUrl')}
                name="sourceUrl"
                type="url"
                maxLength={2000}
                placeholder="https://"
                aria-invalid={errors.sourceUrl ? true : undefined}
              />
              <p className="hint">Reused if it is already in the sources list, otherwise added when you save.</p>
              {errors.sourceUrl && <p className="err-msg">{errors.sourceUrl}</p>}
            </div>
            <div className={errors.sourceTitle ? 'field err' : 'field'}>
              <label htmlFor={id('sourceTitle')}>Title</label>
              <input className="input" id={id('sourceTitle')} name="sourceTitle" maxLength={300} />
              <p className="hint">Optional, e.g. "MCC round 2 allotment list 2025".</p>
              {errors.sourceTitle && <p className="err-msg">{errors.sourceTitle}</p>}
            </div>
          </>
        )}
      </fieldset>

      <FieldInput id={id('checkedAt')} f={CHECKED_FIELD} value={initialValue(CHECKED_FIELD, row ? asRow(row) : undefined)} error={errors.checkedAt} />

      <div className="adm-actions">
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : row ? 'Save changes' : 'Add closing rank'}
        </button>
        {onCancel && (
          <button className="btn btn-secondary" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </Form>
  )
}
