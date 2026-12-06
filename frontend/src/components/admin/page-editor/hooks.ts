import { useState } from 'react'

type Keyed<T> = { key: number; value: T }

/**
 * Rows edited in the browser (add, remove, reorder) and sent as a whole list. Starts again from the
 * stored list when that changes (a save got through); a failed save or another part's save keeps
 * what was typed. Not reset with a `key`: remounting duplicated the page's forms in the DOM.
 */
export function useRows<T>(saved: T[]) {
  const toRows = (list: T[]): Keyed<T>[] => list.map((value, key) => ({ key, value }))
  const [rows, setRows] = useState(() => toRows(saved))
  const json = JSON.stringify(saved)
  const [seen, setSeen] = useState(json)
  if (json !== seen) {
    setSeen(json)
    setRows(toRows(saved))
  }
  return {
    rows,
    set: (key: number, value: T) => setRows((rs) => rs.map((r) => (r.key === key ? { key, value } : r))),
    add: (value: T) => setRows((rs) => [...rs, { key: Math.max(-1, ...rs.map((r) => r.key)) + 1, value }]),
    remove: (key: number) => setRows((rs) => rs.filter((r) => r.key !== key)),
    move: (i: number, by: -1 | 1) =>
      setRows((rs) => {
        const out = [...rs]
        ;[out[i], out[i + by]] = [out[i + by], out[i]]
        return out
      }),
  }
}

/**
 * The text of a Markdown field for its preview. Follows typing (`onInput`) and starts again from
 * `saved` when the stored value changes (a save got through and resetForm() refilled the input).
 */
export function usePreviewText(saved: string) {
  const [preview, setPreview] = useState(saved)
  const [seen, setSeen] = useState(saved)
  if (saved !== seen) {
    setSeen(saved)
    setPreview(saved)
  }
  return [preview, setPreview] as const
}
