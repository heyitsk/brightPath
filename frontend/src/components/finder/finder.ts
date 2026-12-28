/*
  College Finder helpers (docs/frontend-handoff-2026-12.md section 13), safe for the browser bundle.
  The search lives in the page address, so a result can be shared, reloaded and gone back to:
  /college-finder?score=600&category=OBC&state=uttar-pradesh&budget=5000000&type=PRIVATE&in=karnataka&q=…
*/
import type { paths } from '../../api/schema'
import { CATEGORIES, isValidScore, type Category } from '../rank/labels'
import type { EnquiryContext } from '../site/enquiry'

type Search = paths['/finder/search']['post']
export type FinderBody = Search['requestBody']['content']['application/json']
export type FinderResponse = Search['responses'][200]['content']['application/json']
export type FinderItem = FinderResponse['india']['items'][number]
type Ownership = NonNullable<FinderBody['ownership']>[number]

export const PATH = '/college-finder'
const MAX_TEXT = 200
const MAX_RANK = 5_000_000

export const TYPES: { value: Ownership; label: string }[] = [
  { value: 'GOVERNMENT', label: 'Government' },
  { value: 'PRIVATE', label: 'Private' },
  { value: 'DEEMED', label: 'Deemed' },
]

/** Whole-course budgets, keyed by rupees as they appear in the address. */
export const BUDGETS: { value: string; label: string }[] = [
  { value: '500000', label: 'Up to ₹5 lakh' },
  { value: '1000000', label: 'Up to ₹10 lakh' },
  { value: '2500000', label: 'Up to ₹25 lakh' },
  { value: '5000000', label: 'Up to ₹50 lakh' },
  { value: '7500000', label: 'Up to ₹75 lakh' },
  { value: '10000000', label: 'Up to ₹1 crore' },
  { value: '15000000', label: 'Up to ₹1.5 crore' },
]

/** The form as strings; '' = not set. `by` says what `value` is: a NEET score or an All-India Rank. */
export type FinderQuery = {
  by: 'score' | 'rank'
  value: string
  category: Category
  pwd: boolean
  state: string
  budget: string
  types: Ownership[]
  inState: string
  q: string
}

export type StateOption = { slug: string; name: string }
export type FieldErrors = Partial<Record<'value' | 'state', string>>

const SLUG = /^[a-zA-Z0-9-]{1,60}$/
const slugOrNone = (v: string | null) => (v && SLUG.test(v) ? v : '')

export function readQuery(p: URLSearchParams): FinderQuery {
  // Without JavaScript the number is always sent as `score`, and `by` says what it is.
  const by = p.has('rank') || p.get('by') === 'rank' ? 'rank' : 'score'
  return {
    by,
    value: (p.get(by) || p.get('score') || '').trim().slice(0, 12),
    category: CATEGORIES.find((c) => c.value === p.get('category'))?.value ?? 'GENERAL',
    pwd: p.get('pwd') === '1',
    state: slugOrNone(p.get('state')),
    budget: BUDGETS.find((b) => b.value === p.get('budget'))?.value ?? '',
    types: TYPES.filter((t) => p.getAll('type').includes(t.value)).map((t) => t.value),
    inState: slugOrNone(p.get('in')),
    q: (p.get('q') ?? '')
      .replaceAll('\0', '')
      .trim()
      .slice(0, MAX_TEXT)
      // An emoji cut in half at the limit.
      .replace(/[\uD800-\uDBFF]$/, ''),
  }
}

/** The address of a search; what is not set is left out. */
export function finderHref(q: Partial<FinderQuery> & Pick<FinderQuery, 'by' | 'value' | 'category'>): string {
  const p = new URLSearchParams({ [q.by]: q.value.trim(), category: q.category })
  if (q.pwd) p.set('pwd', '1')
  // Kept when empty in a sent form, so the page can say that it is missing.
  if (q.state !== undefined) p.set('state', q.state)
  if (q.budget) p.set('budget', q.budget)
  for (const t of q.types ?? []) p.append('type', t)
  if (q.inState) p.set('in', q.inState)
  if (q.q?.trim()) p.set('q', q.q.trim())
  return `${PATH}?${p}`
}

/** What is missing or wrong, checked before sending; the API stays the final check. */
export function checkQuery(q: FinderQuery): FieldErrors {
  const errors: FieldErrors = {}
  if (q.by === 'score') {
    if (!isValidScore(q.value)) errors.value = 'Enter a whole number from -180 to 720.'
  } else {
    // Ranks are often typed with commas: 1,25,000.
    const rank = q.value.replaceAll(',', '')
    if (!/^\d+$/.test(rank) || Number(rank) < 1 || Number(rank) > MAX_RANK) errors.value = 'Enter your All-India Rank as a whole number, for example 25000.'
  }
  if (!q.state) errors.state = 'Choose your home state.'
  return errors
}

export function toBody(q: FinderQuery, cursor?: string): FinderBody {
  const number = Number(q.value.replaceAll(',', ''))
  return {
    ...(q.by === 'rank' ? { rank: number } : { score: number }),
    category: q.category,
    pwd: q.pwd,
    homeStateSlug: q.state,
    ...(q.budget ? { budgetInr: Number(q.budget) } : {}),
    ...(q.types.length ? { ownership: q.types } : {}),
    ...(q.inState ? { stateSlugs: [q.inState] } : {}),
    ...(q.q ? { text: q.q } : {}),
    ...(cursor ? { cursor } : {}),
  }
}

/** What the counsellor gets with the enquiry. A rank is never sent: the server works it out from a score. */
export function enquiryContext(q: FinderQuery, items: FinderItem[]): EnquiryContext {
  return {
    ...(q.by === 'score' ? { score: Number(q.value) } : {}),
    category: q.category,
    ...(q.pwd ? { pwd: true } : {}),
    homeStateSlug: q.state,
    ...(q.budget ? { budgetInr: Number(q.budget) } : {}),
    ...(q.q ? { searchText: q.q } : {}),
    ...(items.length ? { collegeSlugs: items.slice(0, 10).map((i) => i.college.slug) } : {}),
  }
}
