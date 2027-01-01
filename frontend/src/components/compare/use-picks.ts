import { useState } from 'react'
import { MAX_COLLEGES } from './compare'

export type Pick = { slug: string; name: string }
export type Picks = { list: Pick[]; toggle: (c: Pick) => void; clear: () => void }

/**
 * The colleges ticked for comparing on one page. Keep it in the route, so it outlives a new search,
 * filter or page of the list. It is not stored: leaving the page forgets it (the comparison's own
 * address is what a student keeps or shares).
 */
export function usePicks(): Picks {
  const [list, setList] = useState<Pick[]>([])
  return {
    list,
    toggle: ({ slug, name }) =>
      setList((now) => {
        if (now.some((p) => p.slug === slug)) return now.filter((p) => p.slug !== slug)
        return now.length < MAX_COLLEGES ? [...now, { slug, name }] : now
      }),
    clear: () => setList([]),
  }
}
