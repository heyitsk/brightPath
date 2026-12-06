/*
  Form helpers shared by the page editors (country page, state counselling page). Each editor
  is split into parts; every part is its own form and sends only the fields that changed.
*/

/** Input id of a page field; the "ready to publish" list links to `#cp-<field>`. */
export const cpId = (name: string) => `cp-${name}`

/** Hidden input that carries the row count of a list, so empty trailing rows are still read. */
export const countName = (list: string) => `_n.${list}`

/** Under every Markdown field, with a live preview below it. */
export const MARKDOWN_HINT = 'Markdown: **bold**, - list, [link](url). HTML is not allowed.'

export const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
export const textOrNull = (form: FormData, name: string) => text(form, name) || null

/** Only the fields of `read` that differ from `before`, or null when nothing changed. */
export function diffBody<B extends object>(read: B, before: Record<string, unknown>): { body: B; count: number } | null {
  const body: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(read)) {
    if (JSON.stringify(value) !== JSON.stringify(before[name])) body[name] = value
  }
  const count = Object.keys(body).length
  return count === 0 ? null : { body: body as B, count }
}

/**
 * API field paths (`/steps/1/title`, `sources.0.sourceId`) -> the editor's input names. Paths that
 * belong to another part, or to no input, go to `rest` for the toast. `rename` maps a path the
 * API reports on a field the form names differently (the country's `typicalFeeRange`).
 */
export function splitErrors(
  fieldErrors: Record<string, string>,
  partFields: string[],
  inputs: Set<string>,
  rename: (name: string) => string = (n) => n,
) {
  const byField: Record<string, string> = {}
  const rest: string[] = []
  for (const [path, message] of Object.entries(fieldErrors)) {
    const name = rename(path.replace(/^\//, '').replace(/\//g, '.'))
    const top = name.split('.')[0]
    if (partFields.includes(top)) {
      // A list-level problem ("at most 15") is shown under the list itself.
      const key = inputs.has(name) ? name : top
      byField[key] = byField[key] ? `${byField[key]} ${message}` : message
    } else rest.push(message)
  }
  return { byField, rest }
}

/** The 422 field list of an API error body. */
export const fieldsOf = (error: unknown) =>
  (error as { error?: { fields?: { path: string; message: string }[] } } | undefined)?.error?.fields ?? []
