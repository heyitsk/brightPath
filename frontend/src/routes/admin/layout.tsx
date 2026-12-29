import { Form, isRouteErrorResponse, NavLink, Outlet, redirect } from 'react-router'
import { adminApi } from '../../api/client.browser'
import { handleApiError, safeCall } from '../../api/errors'
import type { EnquiryChannel, PhoneOtpState } from '../../components/admin/enquiries/types'
import { canOpen, ENQUIRIES_HREF, NEWS_HREF, sectionsFor } from '../../components/admin/sections'
import { ADMIN_BRAND_NAME } from '../../components/site/config'
import { formatNumber } from '../../components/shared/format'
import adminStyles from '../../styles/pages/admin.css?url'
import { ToastProvider } from '../../components/admin/toast/ToastProvider'
import type { Route } from './+types/layout'

export const handle = { admin: true }
export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: adminStyles }]
export const meta: Route.MetaFunction = () => [
  { title: 'Admin' },
  { name: 'robots', content: 'noindex, nofollow' },
]

/** Session check for everything under /admin: 401 → login; forced password change comes first. */
export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  // The news count is fetched alongside the session check. This loader re-runs only on the first
  // load, after a form is sent and when the query string changes, not on every page.
  const statsCall = safeCall(adminApi.GET('/admin/news/stats'))
  const result = await safeCall(adminApi.GET('/admin/auth/me'))
  if (!('data' in result) || !result.data) {
    const failure = handleApiError(result)
    throw new Response(failure.formError, { status: failure.status || 503 })
  }
  const { user } = result.data
  const onChangePage = new URL(request.url).pathname === '/admin/change-password'
  if (user.mustChangePassword && !onChangePage) throw redirect('/admin/change-password')
  // Enquiry numbers only for the roles that may see enquiries (an EDITOR would get 403).
  const enquiryCall =
    !user.mustChangePassword && canOpen(user.role, ENQUIRIES_HREF)
      ? safeCall(adminApi.GET('/admin/enquiries/stats'))
      : null
  const [stats, enquiryStats] = await Promise.all([statsCall, enquiryCall])
  // Only badges and a banner: if a stats call fails, the menu simply shows no number.
  const statsData = 'data' in stats && stats.data && !user.mustChangePassword ? stats.data : null
  const newsWaiting = statsData ? Number(statsData.pending.total) : 0
  const enquiryData = enquiryStats && 'data' in enquiryStats && enquiryStats.data ? enquiryStats.data : null
  const enquiriesNew = enquiryData ? Number(enquiryData.new) : 0
  // Read by the enquiry list for its "not set up yet" banner, so it needs no second stats call.
  const enquiryChannels: EnquiryChannel[] = enquiryData?.channels ?? []
  const phoneOtp: PhoneOtpState | null = enquiryData?.phoneOtp ?? null
  return { user, newsWaiting, enquiriesNew, enquiryChannels, phoneOtp }
}
clientLoader.hydrate = true as const

export function HydrateFallback() {
  return <div className="adm-center">Loading…</div>
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const { user, newsWaiting, enquiriesNew } = loaderData
  const badge = (href: string) =>
    href === NEWS_HREF && newsWaiting > 0
      ? { count: newsWaiting, label: 'waiting' }
      : href === ENQUIRIES_HREF && enquiriesNew > 0
        ? { count: enquiriesNew, label: 'new' }
        : null
  const sections = user.mustChangePassword ? [] : sectionsFor(user.role)
  return (
    <ToastProvider>
      <div className="adm-shell">
        <aside className="adm-side">
          <div className="adm-brand">{ADMIN_BRAND_NAME} admin</div>
          <p className="adm-who">
            <strong>{user.name}</strong>
            {user.role}
          </p>
          <nav aria-label="Admin sections">
            <ul className="adm-nav">
              {sections.map(({ label, href }) => (
                <li key={label}>
                  {href ? (
                    <NavLink to={href}>
                      {label}
                      <NavBadge badge={badge(href)} />
                    </NavLink>
                  ) : (
                    <>
                      {label} <span className="soon">(coming soon)</span>
                    </>
                  )}
                </li>
              ))}
              {!user.mustChangePassword && sections.length === 0 && (
                <li className="soon">No sections for your role yet.</li>
              )}
            </ul>
          </nav>
          <Form method="post" action="/admin/logout">
            <button className="btn btn-light btn-block" type="submit">
              Log out
            </button>
          </Form>
        </aside>
        <main className="adm-main" id="main">
          <Outlet />
        </main>
      </div>
    </ToastProvider>
  )
}

function NavBadge({ badge }: { badge: { count: number; label: string } | null }) {
  if (!badge) return null
  return (
    <>
      {' '}
      <span className="adm-badge" aria-label={`${formatNumber(badge.count)} ${badge.label}`}>
        {formatNumber(badge.count)}
      </span>
    </>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  // The session check above throws its message as text, e.g. when the server cannot be reached.
  const message = isRouteErrorResponse(error) && typeof error.data === 'string' ? error.data : ''
  return (
    <main className="adm-center">
      <div className="adm-card">
        <h1 style={{ fontSize: '1.5rem', marginTop: 0 }}>Admin is unavailable</h1>
        <p>{message || 'The staff area could not be loaded. Please try again in a moment.'}</p>
      </div>
    </main>
  )
}
