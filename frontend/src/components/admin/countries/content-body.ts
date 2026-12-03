import type { paths } from '../../../api/schema'

type ContentPath = paths['/admin/countries/{id}/content']
/** `GET /admin/countries/{id}/content`: the page, `missing[]` and `faqs[]`. */
export type CountryPage = ContentPath['get']['responses'][200]['content']['application/json']
export type Content = CountryPage['content']
export type PutBody = ContentPath['put']['requestBody']['content']['application/json']
export type Rule = Content['recognitionRules'][number]
export type CostRow = Content['costRows'][number]
export type PageSource = Content['sources'][number]

/** Each part of the editor is its own form; saving one sends only its changed fields. */
export type ContentSection = 'text' | 'facts' | 'sources' | 'meta'
export const CONTENT_SECTIONS: ContentSection[] = ['text', 'facts', 'sources', 'meta']

/** The API's own limits (docs/openapi.json), so the inputs stop where the server would refuse. */
export const LIMITS = {
  intro: 4000,
  recognitionExplainer: 4000,
  costNote: 1000,
  line: 300,
  whyStudy: 12,
  admissionSteps: 15,
  cautions: 12,
  rules: 6,
  ruleStrong: 120,
  costRows: 10,
  costLabel: 80,
  sources: 20,
  short: 120,
  heroImageUrl: 1000,
  heroImageHint: 200,
  seoTitle: 70,
  seoDescription: 170,
} as const

export type ListName = 'whyStudy' | 'admissionSteps' | 'cautions'

/** Top-level fields each section sends. Input names are the API's dotted paths (`costRows.1.label`). */
const SECTION_FIELDS: Record<ContentSection, (keyof PutBody)[]> = {
  text: ['intro', 'whyStudy', 'recognitionExplainer', 'recognitionRules', 'admissionSteps', 'cautions'],
  facts: [
    'typicalFeeMinInr',
    'typicalFeeMaxInr',
    'courseLengthMonths',
    'teachingLanguage',
    'intakeMonths',
    'winterLow',
    'currency',
    'costRows',
    'costNote',
  ],
  sources: ['sources', 'lastCheckedAt'],
  meta: ['writtenBy', 'reviewedBy', 'heroImageUrl', 'heroImageHint', 'seoTitle', 'seoDescription'],
}

/** Which section holds a field, for the "ready to publish" links and for sorting 422s. */
export function sectionOf(field: string): ContentSection | undefined {
  const top = field.replace(/^\//, '').split(/[./]/)[0]
  if (top === 'typicalFeeRange') return 'facts'
  return CONTENT_SECTIONS.find((s) => (SECTION_FIELDS[s] as string[]).includes(top))
}

export const MARKDOWN_HINT = 'Markdown, no HTML.'

/** Input id of a content field; the "ready to publish" list links to `#cp-<field>`. */
export const cpId = (name: string) => `cp-${name}`

/** Hidden input that carries the row count of a list, so empty trailing rows are still read. */
export const countName = (list: string) => `_n.${list}`

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
const textOrNull = (form: FormData, name: string) => text(form, name) || null

/** "12,50,000" or "1250000" -> 1250000. Empty -> null. Anything else -> NaN. */
function wholeNumber(raw: string): number | null {
  const s = raw.replace(/[,\s₹]/g, '')
  if (s === '') return null
  return /^\d+$/.test(s) ? Number(s) : Number.NaN
}

type Read = { body: PutBody; fieldErrors: Record<string, string> }

/** Reads the fields of one section from its form, with the browser's own checks (blank lines, numbers). */
export function readSection(section: ContentSection, form: FormData): Read {
  const fieldErrors: Record<string, string> = {}
  const body: PutBody = {}
  const rows = (name: string) => Number(form.get(countName(name)) ?? 0)
  const number = (name: string, what = 'a whole number') => {
    const n = wholeNumber(text(form, name))
    if (Number.isNaN(n)) fieldErrors[name] = `Enter ${what}, or leave it empty.`
    return n
  }

  const lines = (name: ListName) => {
    const out: string[] = []
    for (let i = 0; i < rows(name); i++) {
      const line = text(form, `${name}.${i}`)
      if (!line) fieldErrors[`${name}.${i}`] = 'Write something here, or remove the line.'
      out.push(line)
    }
    return out
  }

  if (section === 'text') {
    body.intro = textOrNull(form, 'intro')
    body.recognitionExplainer = textOrNull(form, 'recognitionExplainer')
    body.whyStudy = lines('whyStudy')
    body.admissionSteps = lines('admissionSteps')
    body.cautions = lines('cautions')
    const rules: Rule[] = []
    for (let i = 0; i < rows('recognitionRules'); i++) {
      const strong = text(form, `recognitionRules.${i}.strong`)
      const rest = text(form, `recognitionRules.${i}.rest`)
      if (!strong) fieldErrors[`recognitionRules.${i}.strong`] = 'Write the bold part, or remove the rule.'
      rules.push({ strong, rest })
    }
    body.recognitionRules = rules
  }

  if (section === 'facts') {
    body.typicalFeeMinInr = number('typicalFeeMinInr', 'whole rupees')
    body.typicalFeeMaxInr = number('typicalFeeMaxInr', 'whole rupees')
    body.courseLengthMonths = number('courseLengthMonths', 'a number of months')
    body.teachingLanguage = textOrNull(form, 'teachingLanguage')
    body.intakeMonths = form
      .getAll('intakeMonths')
      .map(Number)
      .sort((a, b) => a - b)
    body.winterLow = textOrNull(form, 'winterLow')
    const currency = text(form, 'currency').toUpperCase()
    body.currency = currency || null
    body.costNote = textOrNull(form, 'costNote')
    const costRows: CostRow[] = []
    for (let i = 0; i < rows('costRows'); i++) {
      const p = `costRows.${i}`
      const label = text(form, `${p}.label`)
      if (!label) fieldErrors[`${p}.label`] = 'Write what this cost is, or remove the row.'
      // One figure: fill in "from" only; "to" then repeats it.
      const range = (part: 'perYearInr' | 'wholeCourseInr') => {
        const min = number(`${p}.${part}.min`, 'whole rupees')
        const max = number(`${p}.${part}.max`, 'whole rupees')
        if (min === null && !fieldErrors[`${p}.${part}.min`]) fieldErrors[`${p}.${part}.min`] = 'Enter an amount in whole rupees.'
        return { min: min ?? 0, max: max ?? min ?? 0 }
      }
      costRows.push({ label, perYearInr: range('perYearInr'), wholeCourseInr: range('wholeCourseInr') })
    }
    body.costRows = costRows
  }

  if (section === 'sources') {
    const sources: { sourceId: string; checkedAt: string }[] = []
    for (let i = 0; i < rows('sources'); i++) {
      const sourceId = text(form, `sources.${i}.sourceId`)
      const checkedAt = text(form, `sources.${i}.checkedAt`)
      if (!sourceId) fieldErrors[`sources.${i}.sourceId`] = 'Choose a source, or remove the row.'
      if (!checkedAt) fieldErrors[`sources.${i}.checkedAt`] = 'Enter the date it was checked.'
      sources.push({ sourceId, checkedAt })
    }
    body.sources = sources
    body.lastCheckedAt = textOrNull(form, 'lastCheckedAt')
  }

  if (section === 'meta') {
    for (const name of SECTION_FIELDS.meta) (body as Record<string, unknown>)[name] = textOrNull(form, name)
  }

  return { body, fieldErrors }
}

const num = (v: string | number | null | undefined) => (v == null || v === '' ? null : Number(v))
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null)

/** The stored page in the same shape `readSection` produces, so the two can be compared. */
export function storedBody(c: Content): Required<PutBody> {
  return {
    intro: c.intro?.trim() || null,
    whyStudy: c.whyStudy,
    recognitionExplainer: c.recognitionExplainer?.trim() || null,
    recognitionRules: c.recognitionRules.map((r) => ({ strong: r.strong, rest: r.rest })),
    admissionSteps: c.admissionSteps,
    cautions: c.cautions,
    costRows: c.costRows.map((r) => ({
      label: r.label,
      perYearInr: { min: Number(r.perYearInr.min), max: Number(r.perYearInr.max) },
      wholeCourseInr: { min: Number(r.wholeCourseInr.min), max: Number(r.wholeCourseInr.max) },
    })),
    costNote: c.costNote?.trim() || null,
    typicalFeeMinInr: num(c.typicalFeeRange?.minInr),
    typicalFeeMaxInr: num(c.typicalFeeRange?.maxInr),
    courseLengthMonths: num(c.courseLengthMonths),
    teachingLanguage: c.teachingLanguage?.trim() || null,
    intakeMonths: c.intakeMonths.map(Number).sort((a, b) => a - b),
    winterLow: c.winterLow?.trim() || null,
    currency: c.currency?.trim().toUpperCase() || null,
    heroImageUrl: c.heroImageUrl?.trim() || null,
    heroImageHint: c.heroImageHint?.trim() || null,
    writtenBy: c.writtenBy?.trim() || null,
    reviewedBy: c.reviewedBy?.trim() || null,
    seoTitle: c.seoTitle?.trim() || null,
    seoDescription: c.seoDescription?.trim() || null,
    lastCheckedAt: day(c.lastCheckedAt),
    sources: c.sources.map((s) => ({ sourceId: s.sourceId, checkedAt: day(s.checkedAt) ?? '' })),
  }
}

/** The stored values of one section only, as a string that changes when one of them does. */
export function sectionSnapshot(section: ContentSection, stored: Required<PutBody>): string {
  return JSON.stringify(SECTION_FIELDS[section].map((name) => stored[name]))
}

/** Only the fields of `read` that differ from what is stored, or null when nothing changed. */
export function diffContent(read: PutBody, stored: Content): { body: PutBody; count: number } | null {
  const before = storedBody(stored) as Record<string, unknown>
  const body: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(read)) {
    if (JSON.stringify(value) !== JSON.stringify(before[name])) body[name] = value
  }
  const count = Object.keys(body).length
  return count === 0 ? null : { body: body as PutBody, count }
}

/**
 * API field paths (`/costRows/1/label`, `typicalFeeRange.minInr`) -> the editor's input names. Paths
 * that belong to another section, or to no input, go to `rest` for the section's message.
 */
export function splitContentErrors(fieldErrors: Record<string, string>, section: ContentSection, inputs: Set<string>) {
  const byField: Record<string, string> = {}
  const rest: string[] = []
  for (const [path, message] of Object.entries(fieldErrors)) {
    let name = path.replace(/^\//, '').replace(/\//g, '.')
    if (name === 'typicalFeeRange' || name.startsWith('typicalFeeRange.')) name = 'typicalFeeMinInr'
    const top = name.split('.')[0]
    if (sectionOf(name) === section && (inputs.has(name) || (SECTION_FIELDS[section] as string[]).includes(top))) {
      // A list-level problem ("at most 12") is shown under the list itself.
      const key = inputs.has(name) ? name : top
      byField[key] = byField[key] ? `${byField[key]} ${message}` : message
    } else rest.push(message)
  }
  return { byField, rest }
}
