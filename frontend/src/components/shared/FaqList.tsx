import { Icon } from '../Icon'
import { Markdown } from './Markdown'

/** `sort` is optional: API FAQs come already in order, and a stable sort keeps that order. */
type FaqItem = { question: string; answer: string; sort?: number }

/** Questions and answers. Answers are staff Markdown (see Markdown.tsx). Renders nothing without questions. */
export function FaqList({
  faqs,
  title = 'Questions about this college',
  id,
}: {
  faqs: FaqItem[]
  title?: string
  id?: string
}) {
  if (!faqs.length) return null
  return (
    <>
      <h2 id={id}>{title}</h2>
      <div className="faq">
        {[...faqs]
          .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))
          .map((f, i) => (
            <details key={`${i}-${f.question}`}>
              <summary>
                {f.question}
                <Icon name="chevron" />
              </summary>
              <div className="a">
                <Markdown text={f.answer} />
              </div>
            </details>
          ))}
      </div>
    </>
  )
}
