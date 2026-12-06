import { useState } from 'react'
import { Form, useNavigation } from 'react-router'
import type { ApiFailure } from '../../../api/errors'
import { MARKDOWN_HINT } from '../page-editor/body'
import { MarkdownPreview } from '../page-editor/fields'
import { FAQ_LIMITS, faqFieldErrors, type AdminFaq } from './faq-body'

type FaqRow = { key: number; question: string; answer: string; isPublished: boolean }

const ROW_FIELD = /^faq\.\d+\.(question|answer|isPublished)$/

/**
 * The FAQs of one page (country, state or guide) or one site-wide scope. The whole ordered list is
 * edited in the browser and saved in one go: the API's PUT replaces the list. A question can be kept
 * but hidden from the site with "Show on the site". The page shows the save result as a toast;
 * problems with one question show under it.
 */
export function FaqEditor(props: {
  faqs: AdminFaq[]
  /** The `intent` the page's action handles for this editor. */
  intent?: string
  /** The last refused save of this editor: its field errors show under the questions. */
  failure?: ApiFailure
  readOnly: boolean
}) {
  const { faqs, intent = 'faqs', failure, readOnly } = props
  const busy = useNavigation().state !== 'idle'
  const toRows = (list: AdminFaq[]): FaqRow[] =>
    list.map((f, i) => ({ key: i, question: f.question, answer: f.answer, isPublished: f.isPublished }))
  const [rows, setRows] = useState<FaqRow[]>(() => toRows(faqs))
  // Start again from the server's list when it changes (a save got through). Saving another section
  // or a failed save leaves it the same, so unsaved questions are kept. Not done with a `key`:
  // remounting duplicated the page's forms in the DOM.
  const saved = JSON.stringify(faqs.map((f) => [f.question, f.answer, f.isPublished]))
  const [seen, setSeen] = useState(saved)
  if (saved !== seen) {
    setSeen(saved)
    setRows(toRows(faqs))
  }

  const err = faqFieldErrors(failure?.fieldErrors ?? {})
  const listErrors = Object.entries(err)
    .filter(([name]) => !ROW_FIELD.test(name))
    .map(([, message]) => message)

  const edit = (key: number, change: Partial<FaqRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)))
  const move = (i: number, by: -1 | 1) =>
    setRows((rs) => {
      const out = [...rs]
      ;[out[i], out[i + by]] = [out[i + by], out[i]]
      return out
    })
  const add = () =>
    setRows((rs) => [...rs, { key: Math.max(-1, ...rs.map((r) => r.key)) + 1, question: '', answer: '', isPublished: true }])
  const full = rows.length >= FAQ_LIMITS.items

  return (
    <Form method="post" className="adm-form adm-wide" preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="faqCount" value={rows.length} />
      {listErrors.length > 0 && (
        <ul className="err-msg" style={{ margin: '0 0 16px', paddingLeft: 20 }}>
          {listErrors.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      {readOnly && <p className="hint">Your role can see the questions but not change them.</p>}
      <p className="hint">
        Shown on the page in this order. Saving replaces the whole list. Up to {FAQ_LIMITS.items} questions.
      </p>
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {rows.length === 0 && <p>No questions yet.</p>}
        {rows.map((r, i) => {
          const q = `faq.${i}.question`
          const a = `faq.${i}.answer`
          return (
            <div key={r.key} className="adm-card" style={{ maxWidth: 'none', marginBottom: 16 }}>
              <div className={err[q] ? 'field err' : 'field'}>
                <label htmlFor={`faq-${r.key}-q`}>Question {i + 1}</label>
                <input
                  className="input"
                  id={`faq-${r.key}-q`}
                  name={q}
                  value={r.question}
                  maxLength={FAQ_LIMITS.question}
                  onChange={(e) => edit(r.key, { question: e.target.value })}
                  aria-invalid={err[q] ? true : undefined}
                  aria-describedby={err[q] ? `faq-${r.key}-q-err` : undefined}
                  required
                />
                {err[q] && (
                  <p className="err-msg" id={`faq-${r.key}-q-err`}>
                    {err[q]}
                  </p>
                )}
              </div>
              <div className={err[a] ? 'field err' : 'field'}>
                <label htmlFor={`faq-${r.key}-a`}>Answer</label>
                <textarea
                  className="input"
                  id={`faq-${r.key}-a`}
                  name={a}
                  rows={4}
                  value={r.answer}
                  maxLength={FAQ_LIMITS.answer}
                  onChange={(e) => edit(r.key, { answer: e.target.value })}
                  aria-invalid={err[a] ? true : undefined}
                  aria-describedby={err[a] ? `faq-${r.key}-a-hint faq-${r.key}-a-err` : `faq-${r.key}-a-hint`}
                  required
                />
                <p className="hint" id={`faq-${r.key}-a-hint`}>
                  {MARKDOWN_HINT}
                </p>
                {err[a] && (
                  <p className="err-msg" id={`faq-${r.key}-a-err`}>
                    {err[a]}
                  </p>
                )}
                <MarkdownPreview text={r.answer} />
              </div>
              <div className="field">
                <label className="check" htmlFor={`faq-${r.key}-p`}>
                  <input
                    type="checkbox"
                    id={`faq-${r.key}-p`}
                    name={`faq.${i}.isPublished`}
                    checked={r.isPublished}
                    onChange={(e) => edit(r.key, { isPublished: e.target.checked })}
                  />
                  <span>Show on the site</span>
                </label>
                {!r.isPublished && <p className="hint">Kept here but hidden from visitors.</p>}
              </div>
              <div className="adm-actions">
                <button className="btn btn-secondary adm-btn-sm" type="button" onClick={() => move(i, -1)} disabled={i === 0}>
                  Move up
                </button>
                <button
                  className="btn btn-secondary adm-btn-sm"
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === rows.length - 1}
                >
                  Move down
                </button>
                <button
                  className="btn btn-secondary adm-btn-sm"
                  type="button"
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  Remove
                </button>
              </div>
            </div>
          )
        })}
        {!readOnly && (
          <div className="adm-actions">
            <button className="btn btn-secondary" type="button" onClick={add} disabled={full}>
              Add a question
            </button>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save FAQs'}
            </button>
          </div>
        )}
        {full && !readOnly && <p className="hint">That is the most a page can have. Remove one to add another.</p>}
      </fieldset>
    </Form>
  )
}
