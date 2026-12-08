/**
 * A summary is Markdown; in a one-line card it is shown as plain words: links keep their text,
 * and emphasis, code and heading marks are dropped. React escapes the rest, so HTML stays text.
 */
export function plainSummary(md: string): string {
  return md
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/^\s{0,3}(#{1,6}|>|[-+*]|\d+\.)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}
