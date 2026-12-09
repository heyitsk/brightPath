import { ContentPage } from '../components/pages/ContentPage'
import { contentMeta } from '../components/pages/content-meta'
import { PageError } from '../components/shared/PageError'
import { loadFixedPage } from '../data/pages.server'
import type { Route } from './+types/about'

/** The published About page (kind ABOUT), at /about whatever its slug. */
export function loader({ request, context }: Route.LoaderArgs) {
  return loadFixedPage(request, context, 'ABOUT')
}

// Same for every visitor, so shared caches may keep it for five minutes.
export function headers() {
  return { 'Cache-Control': 'public, s-maxage=300' }
}

export const meta: Route.MetaFunction = ({ data }) => contentMeta(data)

export default function About({ loaderData }: Route.ComponentProps) {
  return <ContentPage data={loaderData} />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} notFoundTitle="Page not found" />
}
