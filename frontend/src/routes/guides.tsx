import { apiFor } from '../api/client.server'
import { GuideList } from '../components/pages/GuideList'
import { Crumbs } from '../components/shared/Crumbs'
import { HOME } from '../components/shared/home'
import { PageError } from '../components/shared/PageError'
import { GUIDES_PATH } from '../data/page-paths'
import { listGuides, pageNotFound } from '../data/pages.server'
import { canonicalUrl } from '../site'
import homeStyles from '../styles/pages/home.css?url'
import type { Route } from './+types/guides'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: homeStyles }]

/** Every published guide in the staff's order. With none published the page does not exist (404). */
export async function loader({ request }: Route.LoaderArgs) {
  const guides = await listGuides(apiFor(request))
  if (guides.length === 0) throw pageNotFound()
  return { guides, canonical: canonicalUrl(GUIDES_PATH) }
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data }) => {
  if (!data) return [{ title: 'Page not found' }]
  return [
    { title: 'NEET guides in plain words' },
    {
      name: 'description',
      content:
        'NEET, counselling and MBBS guides written by our counsellors and checked against the official notices, with the date of the last check.',
    },
    { tagName: 'link', rel: 'canonical', href: data.canonical },
  ]
}

export default function Guides({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME]} current="NEET guides" />
        <header className="page-head">
          <h1>NEET guides in plain words</h1>
          <p className="lead">Written by our counsellors, checked against the official notice, with the date of the last check.</p>
        </header>
      </div>
      <div className="wrap" style={{ paddingBottom: 64 }}>
        <GuideList guides={loaderData.guides} showDate />
      </div>
    </>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
