/*
  Compare helpers (docs/compare-page-plan.md; API: docs/frontend-handoff-2026-12.md section 14), safe
  for the browser bundle. The comparison lives in the page address, which is also the share link:
  /compare?slugs=a,b,c&category=OBC. `q` is the search for another college to add.
*/
import type { paths } from '../../api/schema'
import { OWNERSHIP } from '../college/college-data'
import { CATEGORIES, fmt, type Category } from '../rank/labels'
import { formatInrShort } from '../shared/format'

export type CompareResponse = paths['/compare/']['get']['responses'][200]['content']['application/json']
export type CompareCollege = CompareResponse['colleges'][number]
export type CompareRow = CompareResponse['rows'][number]
type Value = CompareRow['values'][number]

export const PATH = '/compare'
export const MAX_COLLEGES = 3
const MAX_Q = 100
const SLUG = /^[a-z0-9-]{1,120}$/

export type CompareQuery = {
  slugs: string[]
  /** How many addresses in the link cannot be a college at all. */
  broken: number
  category: Category
  q: string
}

export function readQuery(p: URLSearchParams): CompareQuery {
  const all = [...new Set(p.getAll('slugs').flatMap((v) => v.split(',')).map((s) => s.trim().toLowerCase()).filter(Boolean))]
  const slugs = all.filter((s) => SLUG.test(s))
  return {
    slugs,
    broken: all.length - slugs.length,
    category: CATEGORIES.find((c) => c.value === p.get('category'))?.value ?? 'GENERAL',
    // Null characters and an emoji cut in half at the limit would make the API call fail.
    q: (p.get('q') ?? '')
      .replaceAll('\0', '')
      .trim()
      .slice(0, MAX_Q)
      .replace(/[\uD800-\uDBFF]$/, ''),
  }
}

/** The address of a comparison; General is the default and is left out. Slugs need no escaping, so the commas stay readable. */
export function compareHref(slugs: string[], category: Category = 'GENERAL'): string {
  const parts = [slugs.length ? `slugs=${slugs.join(',')}` : '', category === 'GENERAL' ? '' : `category=${category}`].filter(Boolean)
  return parts.length ? `${PATH}?${parts.join('&')}` : PATH
}

export const GROUP_LABEL: Record<CompareRow['group'], string> = {
  BASICS: 'The college',
  FEES: 'Fees',
  COURSE: 'Course and hospital',
  RECOGNITION: 'Recognition',
  ADMISSION: 'Seats and closing ranks',
}

export const applies = (row: CompareRow, c: CompareCollege) => row.appliesTo === 'BOTH' || row.appliesTo === c.kind

/** No college in the comparison has a value: the row is left out and named under the table. */
export const isEmptyRow = (row: CompareRow) => row.values.every((v) => v === null)

/** Codes in plain words. A foreign college is never "approved": it is listed in WDOMS and meets the NMC 2021 rules. */
const STATUS_TEXT: Record<string, Record<string, string>> = {
  wdomsStatus: { LISTED: 'Listed in WDOMS', NOT_LISTED: 'Not listed in WDOMS', UNKNOWN: 'WDOMS listing unknown' },
  nmc2021Status: { MEETS: 'Meets NMC 2021 rules', DOES_NOT_MEET: 'Does not meet NMC 2021 rules', UNKNOWN: 'NMC 2021 rules unknown' },
  nmcAlert: { NONE: 'No NMC alert found', ADVISORY: 'NMC alert', WARNING: 'NMC alert' },
}

const BAD = new Set(['NOT_LISTED', 'DOES_NOT_MEET', 'ADVISORY', 'WARNING'])

/** A value the student should not miss: an alert, a missing listing or recognition. */
export const isBad = (row: CompareRow, value: Value) =>
  (row.unit === 'STATUS' && BAD.has(String(value))) || (row.key === 'nmcRecognised' && value === false)

/** "5 years 6 months": side by side, "66 months" next to "6 years" is hard to compare. */
function yearsAndMonths(total: number): string {
  const [years, months] = [Math.floor(total / 12), total % 12]
  return [years && `${years} ${years === 1 ? 'year' : 'years'}`, months && `${months} ${months === 1 ? 'month' : 'months'}`].filter(Boolean).join(' ')
}

/** One recorded value in plain words; the caller deals with null. */
export function valueText(row: CompareRow, value: NonNullable<Value>, college: CompareCollege): string {
  if (row.key === 'ownership') return OWNERSHIP[college.kind][value as keyof (typeof OWNERSHIP)['INDIA']] ?? String(value)
  if (row.key === 'nmcRecognised') return value ? 'Recognised by NMC' : 'Not on the NMC recognised list'
  if (row.key === 'serviceBondYears' && Number(value) === 0) return 'No bond'
  switch (row.unit) {
    case 'INR':
      return formatInrShort(Number(value))
    case 'MONTHS':
      return yearsAndMonths(Number(value))
    case 'YEARS':
      return Number(value) === 1 ? '1 year' : `${Number(value)} years`
    case 'COUNT':
    case 'RANK':
      return fmt(Number(value))
    case 'BOOLEAN':
      return value ? 'Yes' : 'No'
    case 'STATUS':
      return STATUS_TEXT[row.key]?.[String(value)] ?? String(value)
    default:
      return String(value)
  }
}

/** "Pune, Maharashtra" or "Kazan, Russia". */
export const placeOf = (c: Pick<CompareCollege, 'city' | 'kind' | 'state' | 'country'>) =>
  [c.city, c.kind === 'INDIA' ? c.state?.name : c.country?.name].filter(Boolean).join(', ')
