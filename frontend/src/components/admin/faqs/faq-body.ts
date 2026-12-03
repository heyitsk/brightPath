import { adminApi } from '../../../api/client.browser'
import type { paths } from '../../../api/schema'

type FaqGet = paths['/admin/faqs']['get']
/** Site-wide scopes (GLOBAL, RANK_PREDICTOR, COLLEGE_FINDER) take no refId; page scopes need the page's id. */
export type FaqScope = FaqGet['parameters']['query']['scope']
/** One question as the admin API returns it (hidden ones included). */
export type AdminFaq = FaqGet['responses'][200]['content']['application/json']['items'][number]
type FaqItem = paths['/admin/faqs']['put']['requestBody']['content']['application/json']['items'][number]

/** The API's own limits, so the inputs stop where the server would refuse. */
export const FAQ_LIMITS = { items: 30, question: 300, answer: 4000 } as const

/** Form names: `faq.<i>.question`, `faq.<i>.answer`, `faq.<i>.isPublished`, with the row count in `faqCount`. */
export function readFaqItems(form: FormData): FaqItem[] {
  const count = Number(form.get('faqCount') ?? 0)
  const items: FaqItem[] = []
  for (let i = 0; i < count; i++) {
    items.push({
      question: String(form.get(`faq.${i}.question`) ?? '').trim(),
      answer: String(form.get(`faq.${i}.answer`) ?? '').trim(),
      isPublished: form.get(`faq.${i}.isPublished`) === 'on',
    })
  }
  return items
}

/** PUT replaces the whole ordered list of one page (or one site-wide scope). */
export function saveFaqs(scope: FaqScope, refId: string | undefined, form: FormData) {
  return adminApi.PUT('/admin/faqs', { params: { query: { scope, refId } }, body: { items: readFaqItems(form) } })
}

/** API paths `items.3.answer` -> the editor's input names `faq.3.answer`. */
export function faqFieldErrors(fieldErrors: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [path, message] of Object.entries(fieldErrors)) {
    const name = path.replace(/^\//, '').replace(/\//g, '.').replace(/^items\./, 'faq.')
    out[name] = out[name] ? `${out[name]} ${message}` : message
  }
  return out
}
