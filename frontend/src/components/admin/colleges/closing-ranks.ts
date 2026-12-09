/*
  Closing ranks of one Indian college on the college edit page: loading, reading the form, and the
  POST / PATCH bodies. No React here; the editor is ClosingRankEditor.tsx.
*/
import { adminApi } from '../../../api/client.browser'
import type { paths } from '../../../api/schema'
import {
  CATEGORIES,
  CATEGORY_LABEL,
  QUOTAS,
  QUOTA_LABEL,
  ROUNDS,
  ROUND_LABEL,
  type Category,
  type Quota,
  type Round,
} from '../../college/closing-rank-labels'
import { loadOrThrow } from '../crud/runtime'
import type { FieldDef, Opt, ReqBody, Row } from '../crud/types'
import { today } from '../crud/util'

type List = paths['/admin/colleges/{id}/closing-ranks']['get']['responses'][200]['content']['application/json']
export type ClosingRank = List['items'][number]
export type RankList = { items: ClosingRank[]; years: List['years'] }
type CreateBody = ReqBody<paths['/admin/colleges/{id}/closing-ranks']['post']>
type PatchBody = ReqBody<paths['/admin/closing-ranks/{id}']['patch']>

export async function loadClosingRanks(collegeId: string): Promise<RankList> {
  const data = await loadOrThrow<List>(adminApi.GET('/admin/colleges/{id}/closing-ranks', { params: { path: { id: collegeId } } }))
  return { items: data.items, years: data.years }
}

/** Counselling bodies for the select, MCC first (the API's order). */
export async function loadBodyOptions(): Promise<Opt[]> {
  const data = await loadOrThrow<{ items: { id: string; code: string; name: string }[] }>(adminApi.GET('/admin/counselling-bodies'))
  return data.items.map((b) => ({ value: b.id, label: `${b.name} (${b.code})` }))
}

/** Category select: '' = work it out from the label (left out), NONE = not a national category (null). */
export const NO_CATEGORY = 'NONE'
/** PwD select: '' = work it out from the label (left out). */
const AUTO = ''

export type SourceMode = 'existing' | 'new'

/** Every input of the form, as text, exactly as staff typed it. */
export type RankDraft = {
  counsellingBodyId: string
  year: string
  quota: string
  quotaLabel: string
  categoryLabel: string
  category: string
  isPwd: string
  round: string
  closingRank: string
  closingScore: string
  stateRank: string
  seats: string
  sourceMode: SourceMode
  sourceId: string
  sourceUrl: string
  sourceTitle: string
  checkedAt: string
}

const opts = <T extends string>(list: readonly T[], label: Record<T, string>): Opt[] => list.map((v) => ({ value: v, label: label[v] }))

const n = (v: string | number | null | undefined) => (v == null ? '' : String(Number(v)))

/** The fields drawn with FieldInput, in form order. The source chooser is drawn by the editor itself. */
export const RANK_FIELDS: FieldDef[] = [
  { name: 'counsellingBodyId', label: 'Counselling body', kind: 'select', required: true, lookup: 'bodies', value: (r) => (r as unknown as ClosingRank).counsellingBody.id, hint: 'Add a missing one under Counselling bodies.' },
  { name: 'year', label: 'Year', kind: 'number', required: true, min: 2000, max: 2100, hint: 'The counselling (NEET) year, e.g. 2025.', value: (r) => n((r as unknown as ClosingRank).year) },
  { name: 'quota', label: 'Quota', kind: 'select', required: true, options: opts(QUOTAS, QUOTA_LABEL) },
  { name: 'quotaLabel', label: 'Quota as the list names it', kind: 'text', nullable: true, maxLength: 120, hint: 'Required when the quota is "Other quota". Optional otherwise.' },
  { name: 'categoryLabel', label: 'Category as the list shows it', kind: 'text', required: true, maxLength: 60, hint: 'Exactly as written, e.g. UR, OBC-NCL, MBC/DNC or SC-PwD. For deemed and private seats with no category, type "Open to all". This is what the public page shows.' },
  {
    name: 'category',
    label: 'National category',
    kind: 'select',
    options: [...opts(CATEGORIES, CATEGORY_LABEL), { value: NO_CATEGORY, label: 'None of these (a state category)' }],
    emptyLabel: 'Work it out from the label',
    value: (r) => (r as unknown as ClosingRank).category ?? NO_CATEGORY,
    hint: 'Used for filtering. A state category such as MBC is saved as "not national", with a warning.',
  },
  {
    name: 'isPwd',
    label: 'PwD seat',
    kind: 'select',
    options: [
      { value: 'true', label: 'Yes, a PwD seat' },
      { value: 'false', label: 'No' },
    ],
    emptyLabel: 'Work it out from the label',
    value: (r) => String((r as unknown as ClosingRank).isPwd),
    hint: 'A PwD marker in the category label (e.g. SC-PwD) means yes.',
  },
  { name: 'round', label: 'Round', kind: 'select', required: true, options: opts(ROUNDS, ROUND_LABEL) },
  { name: 'closingRank', label: 'Closing All-India Rank', kind: 'number', required: true, min: 1, hint: 'The rank of the last seat allotted.', value: (r) => n((r as unknown as ClosingRank).closingRank) },
  { name: 'closingScore', label: 'Closing NEET score', kind: 'text', nullable: true, maxLength: 10, hint: 'Optional, if the list gives it.', value: (r) => n((r as unknown as ClosingRank).closingScore) },
  { name: 'stateRank', label: 'Closing state rank', kind: 'number', nullable: true, min: 1, hint: 'Optional, if the list gives it.', value: (r) => n((r as unknown as ClosingRank).stateRank) },
  { name: 'seats', label: 'Seats', kind: 'number', nullable: true, min: 0, hint: 'Optional: seats in this quota and category.', value: (r) => n((r as unknown as ClosingRank).seats) },
]

export const CHECKED_FIELD: FieldDef = {
  name: 'checkedAt',
  label: 'Checked on',
  kind: 'date',
  required: true,
  noFuture: true,
  defaultValue: 'today',
  hint: 'When the figure was checked against the source.',
}

export const asRow = (r: ClosingRank) => r as unknown as Row

/** The form as it starts for a saved row. */
export function draftFromRow(r: ClosingRank): RankDraft {
  return {
    counsellingBodyId: r.counsellingBody.id,
    year: n(r.year),
    quota: r.quota,
    quotaLabel: r.quotaLabel ?? '',
    categoryLabel: r.categoryLabel,
    category: r.category ?? NO_CATEGORY,
    isPwd: String(r.isPwd),
    round: r.round,
    closingRank: n(r.closingRank),
    closingScore: n(r.closingScore),
    stateRank: n(r.stateRank),
    seats: n(r.seats),
    sourceMode: 'existing',
    sourceId: r.source.id,
    sourceUrl: '',
    sourceTitle: '',
    checkedAt: r.checkedAt.slice(0, 10),
  }
}

export function readRankForm(form: FormData): RankDraft {
  const text = (k: string) => String(form.get(k) ?? '').trim()
  return {
    counsellingBodyId: text('counsellingBodyId'),
    year: text('year'),
    quota: text('quota'),
    quotaLabel: text('quotaLabel'),
    categoryLabel: text('categoryLabel'),
    category: text('category'),
    isPwd: text('isPwd'),
    round: text('round'),
    closingRank: text('closingRank'),
    closingScore: text('closingScore'),
    stateRank: text('stateRank'),
    seats: text('seats'),
    sourceMode: text('sourceMode') === 'new' ? 'new' : 'existing',
    sourceId: text('sourceId'),
    sourceUrl: text('sourceUrl'),
    sourceTitle: text('sourceTitle'),
    checkedAt: text('checkedAt'),
  }
}

const whole = /^\d+$/
const score = /^\d+(\.\d{1,2})?$/

/** Checks done before any call, so obvious mistakes never reach the API. Keys are form field names. */
export function checkDraft(d: RankDraft): Record<string, string> {
  const e: Record<string, string> = {}
  if (!d.counsellingBodyId) e.counsellingBodyId = 'Choose the counselling body.'
  if (!whole.test(d.year)) e.year = 'Enter the year, e.g. 2025.'
  if (!QUOTAS.includes(d.quota as Quota)) e.quota = 'Choose the quota.'
  if (d.quota === 'OTHER' && !d.quotaLabel) e.quotaLabel = 'Say which quota this is, as the list names it.'
  if (!d.categoryLabel) e.categoryLabel = 'Enter the category as the list shows it, e.g. OBC or MBC/DNC.'
  if (!ROUNDS.includes(d.round as Round)) e.round = 'Choose the round.'
  if (!whole.test(d.closingRank) || Number(d.closingRank) < 1) e.closingRank = 'Enter the closing rank as a whole number.'
  if (d.closingScore && !score.test(d.closingScore)) e.closingScore = 'Enter the score as a number, or leave it empty.'
  if (d.stateRank && !whole.test(d.stateRank)) e.stateRank = 'Enter a whole number, or leave it empty.'
  if (d.seats && !whole.test(d.seats)) e.seats = 'Enter a whole number, or leave it empty.'
  if (d.sourceMode === 'existing' && !d.sourceId) e.sourceId = 'Choose the source, or add a new one.'
  if (d.sourceMode === 'new' && !/^https?:\/\//i.test(d.sourceUrl)) e.sourceUrl = 'Enter the full web address of the official list, starting with https://.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.checkedAt)) e.checkedAt = 'Enter the date the figure was checked.'
  else if (d.checkedAt > today()) e.checkedAt = 'The date cannot be in the future.'
  return e
}

const optionalNumber = (v: string) => (v === '' ? null : Number(v))
const categoryValue = (v: string): Category | null => (v === NO_CATEGORY ? null : (v as Category))

function sourcePart(d: RankDraft): Pick<CreateBody, 'sourceId' | 'source'> {
  return d.sourceMode === 'new' ? { source: { url: d.sourceUrl, title: d.sourceTitle || null } } : { sourceId: d.sourceId }
}

export function createBody(d: RankDraft): CreateBody {
  const body: CreateBody = {
    counsellingBodyId: d.counsellingBodyId,
    year: Number(d.year),
    quota: d.quota as Quota,
    categoryLabel: d.categoryLabel,
    round: d.round as Round,
    closingRank: Number(d.closingRank),
    checkedAt: d.checkedAt,
    ...sourcePart(d),
  }
  if (d.quotaLabel) body.quotaLabel = d.quotaLabel
  if (d.category !== AUTO) body.category = categoryValue(d.category)
  if (d.isPwd !== AUTO) body.isPwd = d.isPwd === 'true'
  if (d.closingScore) body.closingScore = Number(d.closingScore)
  if (d.stateRank) body.stateRank = Number(d.stateRank)
  if (d.seats) body.seats = Number(d.seats)
  return body
}

/** Only what changed against the saved row. "Work it out from the label" sends nothing for that field. */
export function patchBody(d: RankDraft, row: ClosingRank): PatchBody {
  const was = draftFromRow(row)
  const body: PatchBody = {}
  const changed = (k: keyof RankDraft) => d[k] !== was[k]
  if (changed('counsellingBodyId')) body.counsellingBodyId = d.counsellingBodyId
  if (changed('year')) body.year = Number(d.year)
  if (changed('quota')) body.quota = d.quota as Quota
  if (changed('quotaLabel')) body.quotaLabel = d.quotaLabel || null
  if (changed('categoryLabel')) body.categoryLabel = d.categoryLabel
  if (d.category !== AUTO && changed('category')) body.category = categoryValue(d.category)
  if (d.isPwd !== AUTO && changed('isPwd')) body.isPwd = d.isPwd === 'true'
  if (changed('round')) body.round = d.round as Round
  if (changed('closingRank')) body.closingRank = Number(d.closingRank)
  if (changed('closingScore')) body.closingScore = optionalNumber(d.closingScore)
  if (changed('stateRank')) body.stateRank = optionalNumber(d.stateRank)
  if (changed('seats')) body.seats = optionalNumber(d.seats)
  if (d.sourceMode === 'new') body.source = { url: d.sourceUrl, title: d.sourceTitle || null }
  else if (changed('sourceId')) body.sourceId = d.sourceId
  if (changed('checkedAt')) body.checkedAt = d.checkedAt
  return body
}

/** API error paths onto the form's field names (the new-source inputs are flat). */
export function rankFieldErrors(fieldErrors: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [raw, message] of Object.entries(fieldErrors)) {
    const path = raw.replace(/^\//, '').replace(/\//g, '.')
    const name =
      path === 'source.url' || path === 'source'
        ? 'sourceUrl'
        : path === 'source.title'
          ? 'sourceTitle'
          : path
    out[name] ??= message
  }
  return out
}
