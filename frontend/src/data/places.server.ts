/*
  Country pages (GET /countries/{slug}) and state counselling pages (GET /counselling/states/{slug}).
  The API answers 404 for an unknown slug, a country or state that is not live, and a page staff
  have not published; all of those become our normal "page not found". Types come only from
  schema.d.ts. Server only: components import the types.
*/
import { unwrap, type ServerApi } from '../api/client.server'
import type { paths } from '../api/schema'
import type { CollegeCard } from './colleges'

export type CountryPageResponse = paths['/countries/{slug}']['get']['responses'][200]['content']['application/json']
export type StatePageResponse = paths['/counselling/states/{slug}']['get']['responses'][200]['content']['application/json']

/** What the country route renders: the page plus its listed colleges. */
export type CountryPageData = CountryPageResponse & {
  colleges: CollegeCard[]
  /** All listed colleges in the country (the list holds up to 50). */
  collegesTotal: number
  canonical: string
}

/** What the state route renders: the page plus the colleges in its counselling. */
export type StatePageData = StatePageResponse & {
  colleges: CollegeCard[]
  collegesTotal: number
  canonical: string
}

/** A published country page, or null (404). */
export async function getCountryPage(api: ServerApi, slug: string): Promise<CountryPageResponse | null> {
  const result = await api.GET('/countries/{slug}', { params: { path: { slug } } })
  if (result.response.status === 404) return null
  return unwrap(result)
}

/** A published state counselling page, or null (404). */
export async function getStatePage(api: ServerApi, slug: string): Promise<StatePageResponse | null> {
  const result = await api.GET('/counselling/states/{slug}', { params: { path: { slug } } })
  if (result.response.status === 404) return null
  return unwrap(result)
}
