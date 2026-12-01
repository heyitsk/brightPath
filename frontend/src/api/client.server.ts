import createClient from 'openapi-fetch'
import type { paths } from './schema'

const baseUrl = process.env.API_URL ?? 'http://localhost:4000'

/** A typed API client that speaks for one visitor. Only `apiFor()` makes one. */
export type ServerApi = ReturnType<typeof createClient<paths>>

/**
 * The API client for a loader, action or middleware (server only; the `.server` suffix keeps it
 * out of the browser bundle). Types come only from the generated schema.d.ts; run `bun run gen:api`
 * from the repo root after API changes.
 *
 * It takes the website request because the API limits requests per visitor IP, and server-side
 * calls all come from the website's own address. Caddy sets X-Forwarded-For to the visitor's IP
 * (and overwrites anything the visitor sends); it is passed on to the API as received. There is
 * deliberately no client without a request, so no call can leave the header out.
 */
export function apiFor(request: Request): ServerApi {
  const visitorIp = request.headers.get('x-forwarded-for')
  return createClient<paths>({ baseUrl, headers: visitorIp ? { 'x-forwarded-for': visitorIp } : {} })
}

/** The backend's standard error envelope (backendPlan §3.3). */
export type ApiErrorBody = {
  error: {
    code: string
    message: string
    fields?: { path: string; message: string }[]
    requestId: string
  }
}

/**
 * Unwraps an openapi-fetch result: returns `data`, or throws a Response that the
 * nearest route ErrorBoundary receives (status and the API's error code/message kept).
 */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.data !== undefined) return result.data
  const body = result.error as Partial<ApiErrorBody> | undefined
  throw Response.json(
    {
      code: body?.error?.code ?? 'API_ERROR',
      message: body?.error?.message ?? 'The API returned an unexpected response.',
      requestId: body?.error?.requestId,
    },
    { status: result.response.status || 502 },
  )
}
