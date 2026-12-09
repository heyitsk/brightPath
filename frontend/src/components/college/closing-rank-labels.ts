/*
  Plain words for the closing-rank enums, shared by the public college page and the admin editor.
  Browser-safe. The enum lists also whitelist URL filters, so a bad link never reaches the API.
*/
import type { paths } from '../../api/schema'

type PublicQuery = NonNullable<paths['/colleges/{slug}/closing-ranks']['get']['parameters']['query']>
export type Quota = NonNullable<PublicQuery['quota']>
export type Category = NonNullable<PublicQuery['category']>
export type Round = NonNullable<PublicQuery['round']>

export const QUOTA_LABEL: Record<Quota, string> = {
  ALL_INDIA: 'All India quota',
  STATE: 'State quota',
  MANAGEMENT: 'Management quota',
  NRI: 'NRI quota',
  DEEMED: 'Deemed university quota',
  CENTRAL_INSTITUTE: 'Central institute quota',
  ESIC: 'ESIC quota',
  OTHER: 'Other quota',
}

export const ROUND_LABEL: Record<Round, string> = {
  ROUND_1: 'Round 1',
  ROUND_2: 'Round 2',
  ROUND_3: 'Round 3',
  MOP_UP: 'Mop-up round',
  STRAY: 'Stray vacancy round',
  SPECIAL_STRAY: 'Special stray round',
}

export const CATEGORY_LABEL: Record<Category, string> = {
  GENERAL: 'General',
  EWS: 'EWS',
  OBC: 'OBC',
  SC: 'SC',
  ST: 'ST',
  OPEN: 'Open to all',
}

export const QUOTAS = Object.keys(QUOTA_LABEL) as Quota[]
export const ROUNDS = Object.keys(ROUND_LABEL) as Round[]
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[]

/** The quota in plain words; OTHER shows the list's own name for it. */
export const quotaText = (quota: Quota, quotaLabel: string | null) =>
  quota === 'OTHER' && quotaLabel ? quotaLabel : QUOTA_LABEL[quota]

const oneOf = <T extends string>(list: readonly T[], v: string | null): T | undefined =>
  list.find((x) => x === v)
export const asQuota = (v: string | null) => oneOf(QUOTAS, v)
export const asRound = (v: string | null) => oneOf(ROUNDS, v)
export const asCategory = (v: string | null) => oneOf(CATEGORIES, v)
