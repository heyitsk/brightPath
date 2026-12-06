import { useRows } from '../page-editor/hooks'
import { ListBox, RowControls, RowInput } from '../page-editor/rows'
import { cpId } from '../page-editor/body'
import { LIMITS, type CostRow, type ListName, type Rule } from './content-body'

/*
  The country page editor's own list editors. The parts shared with the state page editor
  (fields, rows, sources, publish panel) are in ../page-editor.
*/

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
