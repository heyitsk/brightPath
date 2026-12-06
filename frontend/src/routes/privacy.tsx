import { siteConfigContext } from '../api/site-config.server'
import type { Block } from '../components/legal/plain-markdown'
import { Crumbs } from '../components/shared/Crumbs'
import { HOME } from '../components/shared/home'
import { PageError } from '../components/shared/PageError'
import { privacyBlocks } from '../content/privacy.server'
import type { Route } from './+types/privacy'

export const meta: Route.MetaFunction = () => [
  { title: 'Privacy policy' },
  {
    name: 'description',
    content: 'What we collect when you use the site or ask for a call back, why we keep it, who can see it and how to have it deleted.',
  },
]

/** The text is filled in on the server, so a missing name or address never reaches the page as a placeholder. */
export function loader({ context }: Route.LoaderArgs) {
  const config = context.get(siteConfigContext)?.data
  if (!config) throw new Response('The site settings could not be loaded.', { status: 503 })
  return { blocks: privacyBlocks(config) }
}

export default function Privacy({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME]} current="Privacy policy" />
        <header className="page-head" style={{ paddingBottom: 8 }}>
          <h1>Privacy policy</h1>
        </header>
      </div>
      <div className="wrap" style={{ paddingBottom: 64 }}>
        <article className="prose" style={{ maxWidth: '66ch' }}>
          {loaderData.blocks.map((b, i) => (
            <BlockView key={i} block={b} />
          ))}
        </article>
      </div>
    </>
  )
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case 'h2':
      return <h2>{block.text}</h2>
    case 'h3':
      return <h3>{block.text}</h3>
    case 'p':
      return <p>{block.text}</p>
    case 'ul':
    case 'ol': {
      const List = block.kind
      // Tailwind's reset removes list markers; this text reads as a list, so show them.
      return (
        <List style={{ listStyle: block.kind === 'ul' ? 'disc' : 'decimal' }}>
          {block.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </List>
      )
    }
  }
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
