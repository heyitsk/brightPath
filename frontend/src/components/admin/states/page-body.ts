import type { paths } from '../../../api/schema'
import { countName, diffBody, splitErrors, text, textOrNull } from '../page-editor/body'

type PagePath = paths['/admin/states/{id}/counselling']
/** `GET /admin/states/{id}/counselling`: the state, its page, `missing[]` and `faqs[]`. */
export type StatePage = PagePath['get']['responses'][200]['content']['application/json']
export type Counselling = StatePage['counselling']
export type PutBody = PagePath['put']['requestBody']['content']['application/json']
export type Step = NonNullable<PutBody['steps']>[number]

/** Each part of the editor is its own form; saving one sends only its changed fields. */
export type PagePart = 'body' | 'steps' | 'sources' | 'meta'
export const PAGE_PARTS: PagePart[] = ['body', 'steps', 'sources', 'meta']

/** The API's own limits (docs/openapi.json), so the inputs stop where the server would refuse. */
export const LIMITS = {
  seatsRule: 2000,
  whoCanApply: 2000,
  steps: 15,
  stepTitle: 120,
  stepDescription: 1000,
  dateNote: 160,
  sources: 20,
  seoTitle: 70,
  seoDescription: 170,
} as const

/** Top-level fields each part sends. Input names are the API's dotted paths (`steps.1.title`). */
const PART_FIELDS: Record<PagePart, (keyof PutBody)[]> = {
  body: ['counsellingBodyId', 'seatsRule', 'whoCanApply'],
  steps: ['steps'],
  sources: ['sources', 'lastCheckedAt'],
  meta: ['seoTitle', 'seoDescription'],
}

/**
 * Which part holds a field, for the "ready to publish" links and for sorting 422s. The API names
 * the body `counsellingBody` in `missing[]` and `counsellingBodyId` in the PUT.
 */
export function partOf(field: string): PagePart | undefined {
  const top = field.replace(/^\//, '').split(/[./]/)[0]
  const name = top === 'counsellingBody' ? 'counsellingBodyId' : top
  return PAGE_PARTS.find((p) => (PART_FIELDS[p] as string[]).includes(name))
}

/** Input id a missing field links to (the list's fieldset for steps and sources). */
export const anchorName = (field: string) => {
  const top = field.replace(/^\//, '').split(/[./]/)[0]
  return top === 'counsellingBody' ? 'counsellingBodyId' : top
}

type Read = { body: PutBody; fieldErrors: Record<string, string> }

/** Reads the fields of one part from its form, with the browser's own checks. */
export function readPart(part: PagePart, form: FormData): Read {
  const fieldErrors: Record<string, string> = {}
  const body: PutBody = {}
  const rows = (name: string) => Number(form.get(countName(name)) ?? 0)

  if (part === 'body') {
    body.counsellingBodyId = textOrNull(form, 'counsellingBodyId')
    body.seatsRule = textOrNull(form, 'seatsRule')
    body.whoCanApply = textOrNull(form, 'whoCanApply')
  }

  if (part === 'steps') {
    const steps: Step[] = []
    for (let i = 0; i < rows('steps'); i++) {
      const p = `steps.${i}`
      const title = text(form, `${p}.title`)
      if (!title) fieldErrors[`${p}.title`] = 'Write what the student does in this step, or remove the step.'
      // An empty date stays null: dates come only from the official notice, never a guess.
      steps.push({
        title,
        description: textOrNull(form, `${p}.description`),
        date: textOrNull(form, `${p}.date`),
        dateNote: textOrNull(form, `${p}.dateNote`),
      })
    }
    body.steps = steps
  }

  if (part === 'sources') {
    const sources: { sourceId: string; checkedAt: string }[] = []
    for (let i = 0; i < rows('sources'); i++) {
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
  }

  return { body, fieldErrors }
}

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null)
const trimmed = (s: string | null | undefined) => s?.trim() || null

/** The stored page in the same shape `readPart` produces, so the two can be compared. */
export function storedBody(c: Counselling): Required<PutBody> {
  return {
    counsellingBodyId: c.counsellingBody?.id ?? null,
    seatsRule: trimmed(c.seatsRule),
    whoCanApply: trimmed(c.whoCanApply),
    steps: [...c.steps]
      .sort((a, b) => Number(a.sort) - Number(b.sort))
      .map((s) => ({ title: s.title.trim(), description: trimmed(s.description), date: day(s.date), dateNote: trimmed(s.dateNote) })),
    sources: c.sources.map((s) => ({ sourceId: s.sourceId, checkedAt: day(s.checkedAt) ?? '' })),
    lastCheckedAt: day(c.lastCheckedAt),
    seoTitle: trimmed(c.seoTitle),
    seoDescription: trimmed(c.seoDescription),
  }
}

/** The stored values of one part only, as a string that changes when one of them does. */
export function partSnapshot(part: PagePart, stored: Required<PutBody>): string {
  return JSON.stringify(PART_FIELDS[part].map((name) => stored[name]))
}

/** Only the fields of `read` that differ from what is stored, or null when nothing changed. */
export const diffPage = (read: PutBody, stored: Counselling) => diffBody(read, storedBody(stored) as Record<string, unknown>)

/** API field paths -> this part's input names; the rest goes to the toast. */
export function splitPageErrors(fieldErrors: Record<string, string>, part: PagePart, inputs: Set<string>) {
  return splitErrors(fieldErrors, PART_FIELDS[part] as string[], inputs, (n) => (n === 'counsellingBody' ? 'counsellingBodyId' : n))
}
