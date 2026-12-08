import type { ReactNode } from 'react'
import type { NavItem } from '../../data/navigation'
import type { ContentPageData } from '../../data/pages.server'
import { Crumbs } from '../shared/Crumbs'
import { FaqList } from '../shared/FaqList'
import { HOME } from '../shared/home'
import { Markdown } from '../shared/Markdown'
import { SourcesList } from '../shared/SourcesList'
import { formatDate } from '../shared/format'

/*
  A staff-written page: About, Contact, How we check, a legal page or a NEET guide. Everything
  comes from the API; a part staff left empty (summary, author, reviewer, check date, FAQs,
  sources) is left out. Markdown is rendered with HTML switched off (Markdown.tsx), so HTML typed
  in a body shows as text.
*/

export function ContentPage(props: {
  data: ContentPageData
  /** Breadcrumb parents after Home. */
  parents?: NavItem[]
  /** Shown after the body, before the FAQs and sources (the Contact page's details). */
  children?: ReactNode
}) {
  const { data, parents = [], children } = props
  const { page, faqs } = data
  const byline = [
    page.authorName ? `Written by ${page.authorName}` : null,
    page.reviewedBy ? `Reviewed by ${page.reviewedBy}` : null,
    page.lastCheckedAt ? `Last checked ${formatDate(page.lastCheckedAt)}` : null,
  ].filter(Boolean)

  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME, ...parents]} current={page.title} />
        <header className="page-head" style={{ paddingBottom: 8 }}>
          <h1>{page.title}</h1>
          <Markdown text={page.summary} className="lead" />
          {byline.length > 0 && (
            <p className="small muted" style={{ margin: 0 }}>
              {byline.join(' · ')}
            </p>
          )}
        </header>
      </div>
      <div className="wrap" style={{ paddingBottom: 64 }}>
        <article className="prose" style={{ maxWidth: '66ch' }}>
          <Markdown text={page.body} />
          {children}
          <FaqList id="faq" title="Questions about this" faqs={faqs} />
          <SourcesList sources={page.sources} />
        </article>
      </div>
    </>
  )
}
