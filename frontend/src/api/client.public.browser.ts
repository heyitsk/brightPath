import createClient from 'openapi-fetch'
import type { paths } from './schema'

/**
 * Typed API client for the few public calls that must come from the visitor's browser, so the
 * API sees the visitor's own IP (e.g. the 5-an-hour enquiry limit). No staff cookie, no
 * X-BP-Admin header. Call it only from event handlers, never from a loader.
 */
export const publicBrowserApi = createClient<paths>({ baseUrl: import.meta.env.VITE_API_URL })
