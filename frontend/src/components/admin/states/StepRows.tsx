import { cpId, MARKDOWN_HINT } from '../page-editor/body'
import { FieldNotes, MarkdownPreview } from '../page-editor/fields'
import { useRows } from '../page-editor/hooks'
import { ListBox, RowControls, RowInput } from '../page-editor/rows'
import { LIMITS, type Step } from './page-body'

type StepDraft = { title: string; description: string; date: string; dateNote: string }

const draft = (s: Step): StepDraft => ({
  title: s.title,
  description: s.description ?? '',
  date: s.date ?? '',
  dateNote: s.dateNote ?? '',
})

/**
 * The counselling steps in order: add, remove, reorder. A step's date is only ever the one in the
 * official notice; until then it stays empty and the page shows the note, or "Date not announced yet".
 */
export function StepRows({ saved, errors }: { saved: Step[]; errors: Record<string, string> }) {
  const list = useRows(saved.map(draft))
  const name = 'steps'
  return (
    <ListBox
      name={name}
      legend="Counselling steps"
      hint="What the student does, in order: register, upload documents, fill choices, allotment rounds…"
      error={errors[name]}
      count={list.rows.length}
      max={LIMITS.steps}
      addLabel="Add a step"
      onAdd={() => list.add({ title: '', description: '', date: '', dateNote: '' })}
    >
      {list.rows.map((r, i) => {
        const p = `${name}.${i}`
        const v = r.value
        const set = (part: keyof StepDraft) => (value: string) => list.set(r.key, { ...v, [part]: value })
        const descId = cpId(`step-${r.key}-description`)
        const descError = errors[`${p}.description`]
        return (
          <div key={r.key} className="adm-card" style={{ maxWidth: 'none', marginBottom: 12, padding: 16 }}>
            <RowInput
              label={`Step ${i + 1}: title`}
              id={cpId(`step-${r.key}-title`)}
              name={`${p}.title`}
              value={v.title}
              maxLength={LIMITS.stepTitle}
              error={errors[`${p}.title`]}
              onChange={set('title')}
            />
            <div className={descError ? 'field err' : 'field'}>
              <label htmlFor={descId}>What the student does</label>
              <textarea
                className="input"
                id={descId}
                name={`${p}.description`}
                rows={3}
                value={v.description}
                maxLength={LIMITS.stepDescription}
                onChange={(e) => set('description')(e.target.value)}
                aria-invalid={descError ? true : undefined}
                aria-describedby={descError ? `${descId}-hint ${descId}-err` : `${descId}-hint`}
              />
              <FieldNotes id={descId} hint={MARKDOWN_HINT} error={descError} />
              <MarkdownPreview text={v.description} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0 12px' }}>
              <RowInput
                label="Date (optional)"
                id={cpId(`step-${r.key}-date`)}
                name={`${p}.date`}
                type="date"
                value={v.date}
                error={errors[`${p}.date`]}
                hint="Only from the official notice. Leave empty until it is announced."
                onChange={set('date')}
              />
              <RowInput
                label="Note while there is no date"
                id={cpId(`step-${r.key}-dateNote`)}
                name={`${p}.dateNote`}
                value={v.dateNote}
                maxLength={LIMITS.dateNote}
                error={errors[`${p}.dateNote`]}
                hint={`E.g. "After the MCC round 1 result". Empty shows "Date not announced yet".`}
                onChange={set('dateNote')}
              />
            </div>
            <RowControls what="step" i={i} count={list.rows.length} move={list.move} remove={() => list.remove(r.key)} />
          </div>
        )
      })}
    </ListBox>
  )
}
