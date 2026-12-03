import { adminApi } from '../../../api/client.browser'
import { handleApiError, safeCall } from '../../../api/errors'
import type { Opt } from '../crud/types'

/** Throws so the page's ErrorBoundary shows the problem (same as the other lookups). */
function fail(result: { error?: unknown; response: Pick<Response, 'ok' | 'status'> }): never {
  const failure = handleApiError(result)
  throw new Response(failure.formError, { status: failure.status || 503 })
}

/** Countries that can be featured: status LIVE. `ids` is for the college filter below. */
export async function loadLiveCountries(): Promise<{ options: Opt[]; ids: Set<string> }> {
  const result = await safeCall(adminApi.GET('/admin/countries', { params: { query: { status: 'LIVE' } } }))
  if (!('data' in result) || !result.data) fail(result)
  const items = result.data.items.filter((c) => c.status === 'LIVE')
  return { options: items.map((c) => ({ value: c.slug, label: c.name })), ids: new Set(items.map((c) => c.id)) }
}

/**
 * Colleges that can be featured: "live on the site" as the API means it (GET /colleges): marked READY,
 * and for a foreign college only once its country is LIVE. READY alone is not enough. The PATCH has
 * the final say; a 422 shows next to the row.
 */
export async function loadLiveColleges(liveCountryIds: Set<string>): Promise<Opt[]> {
  const items: { slug: string; name: string; place: string }[] = []
  let cursor: string | undefined
  for (let page = 0; page < 50; page++) {
    const result = await safeCall(adminApi.GET('/admin/colleges', { params: { query: { status: 'READY', limit: 100, cursor } } }))
    if (!('data' in result) || !result.data) fail(result)
    for (const c of result.data.items) {
      if (c.status !== 'READY') continue
      if (c.kind === 'ABROAD' && !(c.country && liveCountryIds.has(c.country.id))) continue
      items.push({ slug: c.slug, name: c.name, place: [c.city, c.country?.name ?? c.state?.name].filter(Boolean).join(', ') })
    }
    if (!result.data.nextCursor) break
    cursor = result.data.nextCursor
  }
  // The label is what staff type; two colleges with the same name and place get their address too.
  const label = (c: (typeof items)[number]) => (c.place ? `${c.name}, ${c.place}` : c.name)
  const seen = new Map<string, number>()
  for (const c of items) seen.set(label(c), (seen.get(label(c)) ?? 0) + 1)
  return items
    .map((c) => ({ value: c.slug, label: (seen.get(label(c)) ?? 0) > 1 ? `${label(c)} (${c.slug})` : label(c) }))
    .sort((a, b) => a.label.localeCompare(b.label))
}
