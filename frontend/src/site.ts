/*
  The public site's own address. Fixed here, never taken from a request: a forged Host header
  must not end up in a canonical link that a cache then keeps. No imports, so any file may use it.
*/

/** The one public origin (www redirects to it). */
export const SITE_ORIGIN = 'https://mbbspathfinder.com'

/** Canonical address of a public page: SITE_ORIGIN + a path built from API slugs, no query string. */
export const canonicalUrl = (path: string) => `${SITE_ORIGIN}${path}`
