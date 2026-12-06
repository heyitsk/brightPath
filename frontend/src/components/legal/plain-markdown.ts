/*
  A very small reader for the legal pages' Markdown: `##`/`###` headings, `- ` and `1. ` lists and
  paragraphs. Nothing else is interpreted (no bold, links or HTML); text is rendered as plain
  React text. The `#` title is skipped because the page head carries the H1.
*/

export type Block =
  | { kind: 'h2' | 'h3' | 'p'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }

export function parsePlainMarkdown(source: string): Block[] {
  const blocks: Block[] = []
  let para: string[] = []
  let list: { kind: 'ul' | 'ol'; items: string[] } | null = null

  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', text: para.join(' ') })
    if (list) blocks.push(list)
    para = []
    list = null
  }

  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    const bullet = /^[-*]\s+(.*)$/.exec(line)
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line)
    if (!line) {
      flush()
    } else if (heading) {
      flush()
      if (heading[1].length > 1) blocks.push({ kind: heading[1].length === 2 ? 'h2' : 'h3', text: heading[2] })
    } else if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol'
      if (para.length || (list && list.kind !== kind)) flush()
      list ??= { kind, items: [] }
      list.items.push((bullet ?? numbered)![1])
    } else if (list) {
      // A line under a list item continues that item.
      list.items[list.items.length - 1] += ` ${line}`
    } else {
      para.push(line)
    }
  }
  flush()
  return blocks
}

const TOKEN = /\{([a-zA-Z.]+)\}/g

/**
 * Puts the site's own values in place of `{company.legalName}`-style tokens. A paragraph, heading
 * or list item that names a value which is empty (or unknown) is left out entirely, so a
 * placeholder never reaches the page; then lists left empty, and headings whose section ended up
 * empty, are dropped too.
 */
export function fillPlaceholders(blocks: Block[], values: Record<string, string | null | undefined>): Block[] {
  const fill = (text: string): string | null => {
    let missing = false
    const out = text.replace(TOKEN, (_, key: string) => {
      const v = values[key]?.trim()
      if (!v) missing = true
      return v ?? ''
    })
    return missing ? null : out
  }

  const filled: Block[] = []
  for (const b of blocks) {
    if ('items' in b) {
      const items = b.items.map(fill).filter((i): i is string => i !== null)
      if (items.length) filled.push({ kind: b.kind, items })
    } else {
      const text = fill(b.text)
      if (text !== null) filled.push({ kind: b.kind, text })
    }
  }

  // A heading with nothing under it before the next heading of the same or higher level.
  const rank = (b: Block) => (b.kind === 'h2' ? 2 : b.kind === 'h3' ? 3 : 0)
  return filled.filter((b, i) => {
    const r = rank(b)
    if (!r) return true
    const next = filled[i + 1]
    return next !== undefined && (rank(next) === 0 || rank(next) > r)
  })
}
