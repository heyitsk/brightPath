import type { ContentPageData } from '../../data/pages.server'

/** The `meta` of a content route: the staff's search title and description, and the canonical address. */
export function contentMeta(data: ContentPageData | undefined) {
  if (!data) return [{ title: 'Page not found' }]
  const { page } = data
  const description = page.seoDescription ?? page.summary
  return [
    { title: page.seoTitle ?? page.title },
    ...(description ? [{ name: 'description', content: description }] : []),
    { tagName: 'link', rel: 'canonical', href: data.canonical },
  ]
}
