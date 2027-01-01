/*
  Small helpers over the college page data, safe for the browser bundle. data/colleges.ts calls
  the API through the server-only client, so components and route components import only its
  types and use these helpers at render time.
*/
import type { AbroadCollegePage, CollegeCard, CollegeList, CollegePage, IndiaCollegePage } from '../../data/colleges'

export const isAbroad = (c: CollegePage): c is AbroadCollegePage => c.kind === 'ABROAD' && c.abroad !== null
export const isIndia = (c: CollegePage): c is IndiaCollegePage => c.kind === 'INDIA' && c.india !== null

/** The whole-course fee (one figure since API 0.29.0), or null while it is not recorded. */
export type Fee = NonNullable<CollegePage['fee']>

/** The title of the college's fee notice among its sources, if it has one. */
export const feeSourceTitle = (c: CollegePage): string | null => c.sources.find((s) => s.purpose === 'FEE_NOTICE')?.title ?? null

/** Type of college in plain words, by kind of college. */
export const OWNERSHIP = {
  INDIA: { GOVERNMENT: 'Government', PRIVATE: 'Private', DEEMED: 'Deemed university', TRUST: 'Trust' },
  ABROAD: { GOVERNMENT: 'Public university', PRIVATE: 'Private university', DEEMED: 'Deemed university', TRUST: 'Trust' },
} as const

/** The types of Indian college, keyed by their value in the /colleges?type= address. */
export const COLLEGE_TYPES = {
  government: { label: OWNERSHIP.INDIA.GOVERNMENT, ownership: 'GOVERNMENT' },
  private: { label: OWNERSHIP.INDIA.PRIVATE, ownership: 'PRIVATE' },
  deemed: { label: OWNERSHIP.INDIA.DEEMED, ownership: 'DEEMED' },
  trust: { label: OWNERSHIP.INDIA.TRUST, ownership: 'TRUST' },
} as const

/** The types that have colleges, in COLLEGE_TYPES order, with their counts from the facets of a kind=INDIA list. */
export const collegeTypeCounts = (facet: CollegeList['facets']['ownership']) =>
  Object.entries(COLLEGE_TYPES).flatMap(([value, { label, ownership }]) => {
    const count = Number(facet.find((o) => o.value === ownership)?.count ?? 0)
    return count > 0 ? [{ value, label, count }] : []
  })

/** "Pune, Maharashtra · Government" for an Indian college, "Kazan, Russia · Public university" for one abroad. */
export function collegePlace(c: CollegeCard): string {
  const where = [c.city, c.kind === 'INDIA' ? c.state?.name : c.country?.name].filter(Boolean).join(', ')
  return c.ownership ? `${where} · ${OWNERSHIP[c.kind][c.ownership]}` : where
}

const PURPOSE_TITLE: Record<string, string> = {
  WDOMS: 'WDOMS entry',
  FEE_NOTICE: 'College fee notice',
  NMC_NOTICES: 'NMC public notices page',
  NMC_RECOGNITION: 'NMC recognition list',
  SEAT_LIST: 'Seat list',
  COUNSELLING: 'Counselling notice',
  COLLEGE_WEBSITE: 'College website',
}

/** A college's sources for the shared "Sources and dates" list; untitled ones are named by purpose. */
export const collegeSources = (college: CollegePage) =>
  college.sources.map((s) => ({
    title: s.title || PURPOSE_TITLE[s.purpose] || s.purpose,
    url: s.url ?? null,
    checkedAt: s.checkedAt ?? null,
  }))

/** Under a college's sources. */
export const COLLEGE_SOURCES_NOTE = "Spotted something out of date? Tell us and we'll check it. The form is not connected yet."
