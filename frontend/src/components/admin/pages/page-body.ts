import { countName, diffBody, splitErrors, text, textOrNull } from '../page-editor/body'
import { isSlug } from '../../../data/page-paths'
import type { PageRecord, PatchBody } from './data'

/** Each part of the editor is its own form; saving one sends only its changed fields. */
export type PagePart = 'text' | 'sources' | 'meta'
export const PAGE_PARTS: PagePart[] = ['text', 'sources', 'meta']

/** The API's own limits (docs/openapi.json), so the inputs stop where the server would refuse. */
export const LIMITS = {
  slug: 120,
  title: 160,
  summary: 300,
  body: 60000,
  authorName: 120,
  reviewedBy: 120,
  sources: 20,
  seoTitle: 70,
  seoDescription: 170,
} as const

export const SLUG_HINT = 'Lower-case words joined by hyphens, for example aiq-or-state-quota.'
export const SLUG_ERROR = 'Use only lower-case letters and numbers, with single hyphens between words.'

/** Top-level fields each part sends. Input names are the API's dotted paths (`sources.0.sourceId`). */
const PART_FIELDS: Record<PagePart, (keyof PatchBody)[]> = {
  text: ['title', 'slug', 'summary', 'body', 'authorName', 'reviewedBy'],
  sources: ['sources', 'lastCheckedAt'],
  meta: ['seoTitle', 'seoDescription', 'sort'],
}

const topOf = (field: string) => field.replace(/^\//, '').split(/[./]/)[0]

/** Which part holds a field, for the "ready to publish" links. */
export function partOf(field: string): PagePart | undefined {
  const top = topOf(field)
  return PAGE_PARTS.find((p) => (PART_FIELDS[p] as string[]).includes(top))
}

/** Input id a missing field links to (the list's fieldset for sources). */
export const anchorName = topOf

type Read = { body: PatchBody; fieldErrors: Record<string, string> }

/** Reads the fields of one part from its form, with the browser's own checks. */
export function readPart(part: PagePart, form: FormData): Read {
  const fieldErrors: Record<string, string> = {}
  const body: PatchBody = {}

  if (part === 'text') {
    body.title = text(form, 'title')
    if (!body.title) fieldErrors.title = 'Give the page a title.'
    // A locked slug's input is disabled, so the browser does not send it and it is not changed.
    if (form.has('slug')) {
      body.slug = text(form, 'slug')
      if (!isSlug(body.slug)) fieldErrors.slug = SLUG_ERROR
    }
    body.summary = textOrNull(form, 'summary')
    body.body = textOrNull(form, 'body')
    body.authorName = textOrNull(form, 'authorName')
    body.reviewedBy = textOrNull(form, 'reviewedBy')
  }

  if (part === 'sources') {
    const sources: { sourceId: string; checkedAt: string }[] = []
    const rows = Number(form.get(countName('sources')) ?? 0)
    for (let i = 0; i < rows; i++) {
      const sourceId = text(form, `sources.${i}.sourceId`)
      const checkedAt = text(form, `sources.${i}.checkedAt`)
      if (!sourceId) fieldErrors[`sources.${i}.sourceId`] = 'Choose a source, or remove the row.'
      if (!checkedAt) fieldErrors[`sources.${i}.checkedAt`] = 'Enter the date it was checked.'
      sources.push({ sourceId, checkedAt })
    }
    body.sources = sources
    body.lastCheckedAt = textOrNull(form, 'lastCheckedAt')
  }

  if (part === 'meta') {
    body.seoTitle = textOrNull(form, 'seoTitle')
    body.seoDescription = textOrNull(form, 'seoDescription')
    const sort = text(form, 'sort')
    if (!/^\d+$/.test(sort)) fieldErrors.sort = 'Enter a whole number, 0 or more.'
    else body.sort = Number(sort)
  }

  return { body, fieldErrors }
}

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null)
const trimmed = (s: string | null | undefined) => s?.trim() || null

/** The stored page in the same shape `readPart` produces, so the two can be compared. */
export function storedBody(p: PageRecord): Required<PatchBody> {
  return {
    title: p.title.trim(),
    slug: p.slug,
    summary: trimmed(p.summary),
    body: trimmed(p.body),
    authorName: trimmed(p.authorName),
    reviewedBy: trimmed(p.reviewedBy),
    sources: p.sources.map((s) => ({ sourceId: s.sourceId, checkedAt: day(s.checkedAt) ?? '' })),
    lastCheckedAt: day(p.lastCheckedAt),
    seoTitle: trimmed(p.seoTitle),
    seoDescription: trimmed(p.seoDescription),
    sort: Number(p.sort),
  }
}

/** The stored values of one part only, as a string that changes when one of them does. */
export function partSnapshot(part: PagePart, stored: Required<PatchBody>): string {
  return JSON.stringify(PART_FIELDS[part].map((name) => stored[name]))
}

/** Only the fields of `read` that differ from what is stored, or null when nothing changed. */
export const diffPage = (read: PatchBody, stored: PageRecord) => diffBody(read, storedBody(stored) as Record<string, unknown>)

/** API field paths -> this part's input names; the rest goes to the toast. */
export function splitPageErrors(fieldErrors: Record<string, string>, part: PagePart, inputs: Set<string>) {
  return splitErrors(fieldErrors, PART_FIELDS[part] as string[], inputs)
}
