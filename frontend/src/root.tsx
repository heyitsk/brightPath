import {
  createContext,
  data,
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useMatches,
  useRouteError,
  useRouteLoaderData,
} from 'react-router'
import type { Route } from './+types/root'
import { apiFor, unwrap } from './api/client.server'
import { AnnouncementStrip } from './components/site/AnnouncementStrip'
import { BrandBar } from './components/site/BrandBar'
import { ComingSoon } from './components/site/ComingSoon'
import { CoverBar } from './components/site/CoverBar'
import { SiteFooter } from './components/site/SiteFooter'
import { TabBar } from './components/site/TabBar'
import { tabBarItems } from './components/site/tabs'
import { SampleBand, TopBar } from './components/site/TopBar'
import { CLOSED_NAVIGATION } from './data/navigation'
import { getNavigation } from './data/navigation.server'
import { isHiddenPlacePage } from './features'
import { COMING_SOON, isAdminPath, isOpenBeforeLaunch, type ComingSoonData } from './launch'
import stylesheet from './styles/app.css?url'
import archivoLatin from './styles/fonts/archivo-latin.woff2?url'
import martianLatin from './styles/fonts/mm-latin.woff2?url'

export const links: Route.LinksFunction = () => [
  { rel: 'preload', href: archivoLatin, as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' },
  { rel: 'preload', href: martianLatin, as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' },
  { rel: 'stylesheet', href: stylesheet },
  { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
]

/** GET /site/config, or null when the API could not be reached. */
const fetchSiteConfig = (request: Request) =>
  apiFor(request)
    .GET('/site/config')
    .catch(() => null)

/** This request's one /site/config answer: the gate fetches it and the root loader reuses it. */
const siteConfigContext = createContext<Awaited<ReturnType<typeof fetchSiteConfig>>>(null)

/**
 * Before launch nothing public may be cached, so the full site shows as soon as it is switched on.
 * This sits outside the gate: headers of an error thrown in middleware never reach the response.
 */
const noStoreBeforeLaunch: Route.MiddlewareFunction = async ({ context }, next) => {
  const response = await next()
  if (context.get(siteConfigContext)?.data?.site.publicLaunched === false) {
    response.headers.set('Cache-Control', 'no-store')
  }
  return response
}

/**
 * The public site switch (see launch.ts). It runs before any loader, so a closed page loads and
 * sends nothing of its own. Throwing to the root ErrorBoundary keeps the URL; the status stays 200
 * because the container health check fetches "/" and fails on 5xx. `url` is the page's address
 * also for client-side navigations (`request.url` then ends in ".data").
 */
const launchGate: Route.MiddlewareFunction = async ({ request, url, context }) => {
  if (isAdminPath(url.pathname)) return
  const result = await fetchSiteConfig(request)
  context.set(siteConfigContext, result)
  // A failed call is not handled here: the root loader turns it into the error page.
  const config = result?.data
  if (!config || config.site.publicLaunched || isOpenBeforeLaunch(url.pathname)) return
  const page: ComingSoonData = { code: COMING_SOON, siteConfig: config, year: new Date().getFullYear() }
  throw data(page, { status: 200 })
}

/**
 * Country and state pages answer the normal 404 page while PLACE_PAGES_LIVE is off (features.ts).
 * After the gate, so before launch they still show coming soon like every other closed page.
 */
const hiddenPlacePages: Route.MiddlewareFunction = ({ url }) => {
  if (isHiddenPlacePage(url.pathname)) throw data(null, { status: 404 })
}

export const middleware: Route.MiddlewareFunction[] = [noStoreBeforeLaunch, launchGate, hiddenPlacePages]

/** The coming soon page's content when that is what the gate threw, else null. */
function comingSoonFrom(error: unknown): ComingSoonData | null {
  if (!isRouteErrorResponse(error)) return null
  const page = error.data as ComingSoonData | undefined
  return page?.code === COMING_SOON ? page : null
}

export const meta: Route.MetaFunction = ({ error }) => {
  const page = comingSoonFrom(error)
  if (!page) return []
  const brandName = page.siteConfig.brand.name
  return [
    { title: brandName ? `${brandName}: coming soon` : 'Coming soon' },
    { name: 'robots', content: 'noindex' },
  ]
}

/**
 * Site config (brand, contact slots, finder gate size, disclaimer texts) and menu data
 * for every page. Disclaimer and regulator wording must come from /site/config, never be
 * typed into the frontend. Navigation labels are SAMPLE until GET /navigation/explore exists;
 * getNavigation() never throws, so only a /site/config failure stops the page.
 */
export async function loader({ request, url, context }: Route.LoaderArgs) {
  // The admin area is client-only and must keep working when the site API is down.
  const year = new Date().getFullYear()
  if (isAdminPath(url.pathname)) return { admin: true as const, year }

  const result = context.get(siteConfigContext)
  if (!result) {
    throw Response.json(
      { code: 'API_UNREACHABLE', message: 'The site API could not be reached.' },
      { status: 503 },
    )
  }
  const siteConfig = unwrap(result)
  return {
    admin: false as const,
    siteConfig,
    navigation: siteConfig.site.publicLaunched ? await getNavigation(apiFor(request)) : CLOSED_NAVIGATION,
    // Year for the footer copyright line, fixed on the server so hydration matches.
    year,
  }
}

/** What public pages get from the root loader (admin URLs get only `{ admin: true, year }`). */
export type PublicRootData = Extract<Awaited<ReturnType<typeof loader>>, { admin: false }>
export type SiteConfig = PublicRootData['siteConfig']

export function Layout({ children }: { children: React.ReactNode }) {
  const error = useRouteError()
  const root = useRouteLoaderData<typeof loader>('root')
  // Before launch, or with too few tabs, there is no tab bar, so the space the body keeps for it is dropped.
  const noTabBar =
    comingSoonFrom(error) !== null ||
    (root?.admin === false && (!root.siteConfig.site.publicLaunched || !hasTabBar(root)))
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body style={noTabBar ? { paddingBottom: 0 } : undefined}>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

/** Route handle flags: `admin` hides the public chrome, `sample` says which part of a page is SAMPLE content. */
type Handle = { admin?: boolean; sample?: string } | undefined

export default function App({ loaderData }: Route.ComponentProps) {
  const matches = useMatches()
  // Admin routes (handle.admin) render without the public header, footer and tab bar.
  if (matches.some((m) => (m.handle as Handle)?.admin)) return <Outlet />
  // Only pages that still show sample content carry the notice; a "not found" error page has no loader data and none.
  const sample = matches.findLast((m) => m.data !== undefined && (m.handle as Handle)?.sample)
  const sampleText = (sample?.handle as Handle)?.sample
  // Before launch only the pages listed in launch.ts get here, with the brand alone above them.
  const launched = loaderData.admin || loaderData.siteConfig.site.publicLaunched
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {sampleText && <SampleBand text={sampleText} />}
      {launched ? (
        <>
          <AnnouncementStrip />
          <TopBar />
          <CoverBar />
        </>
      ) : (
        <BrandBar />
      )}
      <main id="main">
        <Outlet />
      </main>
      <SiteFooter />
      {launched && !loaderData.admin && hasTabBar(loaderData) && <TabBar />}
    </>
  )
}

/** The phone tab bar has enough tabs to be shown (see tabBarItems in tabs.ts). */
function hasTabBar(root: PublicRootData) {
  return tabBarItems(root.navigation, root.siteConfig.contact).length > 0
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const comingSoon = comingSoonFrom(error)
  if (comingSoon) return <ComingSoon {...comingSoon} />

  let title = 'Something went wrong'
  let detail = 'Please try again in a moment.'

  if (isRouteErrorResponse(error)) {
    title = error.status === 404 ? 'Page not found' : `Error ${error.status}`
    const data = error.data as { message?: string } | undefined
    if (data?.message) detail = data.message
  } else if (import.meta.env.DEV && error instanceof Error) {
    detail = error.message
  }

  return (
    <main className="wrap section">
      <h1>{title}</h1>
      <p className="lead">{detail}</p>
    </main>
  )
}
