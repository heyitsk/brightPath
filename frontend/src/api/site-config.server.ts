import { createContext } from 'react-router'
import { apiFor } from './client.server'

/** GET /site/config, or null when the API could not be reached. */
export const fetchSiteConfig = (request: Request) =>
  apiFor(request)
    .GET('/site/config')
    .catch(() => null)

/**
 * This request's one /site/config answer: the root middleware fetches it, and the root loader and
 * any page loader (the home page's featured colleges) read it from here instead of asking again.
 */
export const siteConfigContext = createContext<Awaited<ReturnType<typeof fetchSiteConfig>>>(null)
