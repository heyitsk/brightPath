import type { ReactNode } from 'react'
import { Markdown } from '../../shared/Markdown'
import { cpId, MARKDOWN_HINT } from './body'
import { usePreviewText } from './hooks'

/** A page's DRAFT / PUBLISHED status. */
export function StatusBadge({ status }: { status: 'DRAFT' | 'PUBLISHED' }) {
  return status === 'PUBLISHED' ? <span className="adm-badge on">Published</span> : <span className="adm-badge">Draft</span>
}

/** What a Markdown field will look like on the site, with the same renderer the site uses. */
export function MarkdownPreview({ text }: { text: string }) {
  return (
    <div className="md-preview" aria-live="off">
      <span className="md-preview-label">Preview</span>
      {text.trim() ? <Markdown text={text} /> : <p className="hint" style={{ margin: 0 }}>Nothing to preview yet.</p>}
    </div>
  )
}

/**
 * Text input or textarea with label, hint and 422 message, named by the API field. Uncontrolled
 * (resetForm() puts the stored value back after a save). A Markdown field gets the Markdown hint
 * and a live preview.
 */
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
  id?: string
}) {
  const { name, label, value, error, markdown, rows, maxLength, type = 'text', max, inputMode } = props
  const id = props.id ?? cpId(name)
  const [preview, setPreview] = usePreviewText(value)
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
        <textarea {...common} rows={rows} onInput={markdown ? (e) => setPreview(e.currentTarget.value) : undefined} />
      ) : (
        <input {...common} type={type} max={max} inputMode={inputMode} autoComplete="off" />
      )}
      <FieldNotes id={id} hint={hint} error={error} />
      {markdown && <MarkdownPreview text={preview} />}
    </div>
  )
}

/** The hint and the 422 message under an input, with the ids its aria-describedby names. */
export function FieldNotes({ id, hint, error }: { id: string; hint?: ReactNode; error?: string }) {
  return (
    <>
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
    </>
  )
}
