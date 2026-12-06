/*
  Small helpers over the college page data, safe for the browser bundle. data/colleges.ts calls
  the API through the server-only client, so components and route components import only its
  types and use these helpers at render time.
*/
import type { AbroadCollegePage, CollegeCard, CollegePage, IndiaCollegePage } from '../../data/colleges'

type FeeLine = CollegePage['fees'][number]

export const isAbroad = (c: CollegePage): c is AbroadCollegePage => c.kind === 'ABROAD' && c.abroad !== null
export const isIndia = (c: CollegePage): c is IndiaCollegePage => c.kind === 'INDIA' && c.india !== null

/** Fee lines in year order. */
export const sortedFees = (fees: FeeLine[]) => [...fees].sort((a, b) => Number(a.yearNumber) - Number(b.yearNumber))

/** The newest check date among the fee lines. */
export const feesChecked = (fees: FeeLine[]) =>
  fees
    .map((l) => l.checkedAt)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1) ?? null

const OWNERSHIP = {
  INDIA: { GOVERNMENT: 'Government', PRIVATE: 'Private', DEEMED: 'Deemed university', TRUST: 'Trust' },
  ABROAD: { GOVERNMENT: 'Public university', PRIVATE: 'Private university', DEEMED: 'Deemed university', TRUST: 'Trust' },
} as const

/** "Pune, Maharashtra · Government" for an Indian college, "Kazan · Public university" for one abroad. */
export function collegePlace(c: CollegeCard): string {
  const where = c.kind === 'INDIA' ? [c.city, c.state?.name].filter(Boolean).join(', ') : c.city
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
