import type { ComponentPropsWithoutRef } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Icon } from '../Icon'

/**
 * Staff-written long text (country intro, state rules, step descriptions, FAQ answers…) is
 * Markdown. This is the ONE place it is turned into React elements, on public pages and in the
 * admin previews alike.
 *
 * Safety: there is no rehype-raw and no dangerouslySetInnerHTML. react-markdown turns any HTML in
 * the text into plain text (it shows as typed), and its default urlTransform drops `javascript:`
 * and other unsafe link targets. Images are not rendered: pages show no embedded pictures.
 */

const PLUGINS = [remarkGfm]
const DISALLOWED = ['img']

/** Absolute web links leave the site: new tab, and no referrer or ranking credit passed on. */
const isExternal = (href: string | undefined) => Boolean(href && /^https?:\/\//i.test(href))

function MdLink({ href, children, node: _node, ...rest }: ComponentPropsWithoutRef<'a'> & { node?: unknown }) {
  // An unsafe target (javascript: and the like) was removed by urlTransform: keep only the words.
  if (!href) return <>{children}</>
  if (!isExternal(href)) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    )
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" {...rest}>
      {children}
      <Icon name="ext" size={14} />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

/**
 * Headings in the text sit inside a page section that already has its own h2, so they are
 * shifted down: # to ### become h3, the rest h4. The page outline stays correct.
 */
const COMPONENTS: Components = {
  h1: ({ node: _node, ...p }) => <h3 {...p} />,
  h2: ({ node: _node, ...p }) => <h3 {...p} />,
  h3: ({ node: _node, ...p }) => <h3 {...p} />,
  h4: ({ node: _node, ...p }) => <h4 {...p} />,
  h5: ({ node: _node, ...p }) => <h4 {...p} />,
  h6: ({ node: _node, ...p }) => <h4 {...p} />,
  a: MdLink,
  table: ({ node: _node, ...p }) => (
    <div className="tbl-wrap">
      <table {...p} />
    </div>
  ),
}

/** Renders nothing for empty text, so callers can hide a block by checking the text alone. */
export function Markdown({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text || !text.trim()) return null
  return (
    <div className={className ? `md ${className}` : 'md'}>
      <ReactMarkdown remarkPlugins={PLUGINS} disallowedElements={DISALLOWED} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  )
}
