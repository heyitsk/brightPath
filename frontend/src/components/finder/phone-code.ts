import { publicBrowserApi } from '../../api/client.public.browser'
import { safeCall } from '../../api/errors'
import type { components, paths } from '../../api/schema'

type Send = paths['/enquiries/otp/send']['post']
type Verify = paths['/enquiries/otp/verify']['post']
type Body<P extends Send | Verify> = P['requestBody']['content']['application/json']
type Ok<P extends Send | Verify> = P['responses'][200]['content']['application/json']

export type CodeResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'invalid'; message: string; fields: Record<string, string> }
  /** Limits, codes switched off, or no SMS possible: the API's message is written for students. Null = no answer. */
  | { kind: 'refused'; message: string | null }

/** Asks for an SMS with a code, or for another one. From the browser: the limits are per visitor IP. */
export const sendPhoneCode = (body: Body<Send>) =>
  read<Ok<Send>>(safeCall(publicBrowserApi.POST('/enquiries/otp/send', { body })))

/** Checks the code; the answer's proof goes with the enquiry. */
export const checkPhoneCode = (body: Body<Verify>) =>
  read<Ok<Verify>>(safeCall(publicBrowserApi.POST('/enquiries/otp/verify', { body })))

async function read<T>(call: Promise<{ data?: unknown; error?: unknown; response: { status: number } }>): Promise<CodeResult<T>> {
  const { data, error, response } = await call
  if (response.status === 200 && data) return { kind: 'ok', data: data as T }
  const body = (error as Partial<components['schemas']['ErrorEnvelope']> | undefined)?.error
  if (response.status === 422) {
    const fields: Record<string, string> = {}
    for (const f of body?.fields ?? []) fields[f.path] ??= f.message
    return { kind: 'invalid', message: body?.message ?? 'Please fix the things below.', fields }
  }
  return { kind: 'refused', message: [409, 429, 503].includes(response.status) ? (body?.message ?? null) : null }
}
