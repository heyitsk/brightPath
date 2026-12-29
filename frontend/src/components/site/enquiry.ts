import { publicBrowserApi } from '../../api/client.public.browser'
import { safeCall } from '../../api/errors'
import type { components, paths } from '../../api/schema'

type Post = paths['/enquiries']['post']
export type EnquiryBody = Post['requestBody']['content']['application/json']
export type EnquirySource = EnquiryBody['source']
export type EnquiryContext = NonNullable<EnquiryBody['context']>
export type EnquiryReceived = Post['responses'][201]['content']['application/json']

/**
 * The source the home page's form sends (API 0.25.0). HEADER_CTA is kept for a "Talk to a
 * counsellor" form opened from the header; enquiries sent before 0.25.0 stay HEADER_CTA.
 */
export const HOME_SOURCE: EnquirySource = 'HOME'

export type EnquiryResult =
  | { kind: 'ok'; data: EnquiryReceived }
  | { kind: 'invalid'; message: string; fields: Record<string, string> }
  | { kind: 'rateLimited'; retryAfter: number | null }
  | { kind: 'failed' }

/**
 * Sends the form from the browser (never from the website's server: the hourly limit is per
 * visitor IP). The same Idempotency-Key on every retry of one form stores one enquiry.
 * `phoneProof` says the number was confirmed with a code (the College Finder's unlock form).
 */
export async function sendEnquiry(body: EnquiryBody, idempotencyKey: string, phoneProof?: string): Promise<EnquiryResult> {
  const result = await safeCall(
    publicBrowserApi.POST('/enquiries', { body, params: { header: { 'idempotency-key': idempotencyKey, ...(phoneProof ? { 'x-phone-proof': phoneProof } : {}) } } }),
  )
  const { status } = result.response
  const data = (result as { data?: EnquiryReceived }).data
  if ((status === 200 || status === 201) && data) return { kind: 'ok', data }
  if (status === 422) {
    const error = (result.error as Partial<components['schemas']['ErrorEnvelope']> | undefined)?.error
    const fields: Record<string, string> = {}
    for (const f of error?.fields ?? []) fields[f.path] ??= f.message
    return { kind: 'invalid', message: error?.message ?? 'Please fix the things below.', fields }
  }
  if (status === 429) {
    const header = 'headers' in result.response ? (result.response as Response).headers.get('retry-after') : null
    const seconds = header ? Number(header) : NaN
    return { kind: 'rateLimited', retryAfter: Number.isFinite(seconds) ? seconds : null }
  }
  return { kind: 'failed' }
}

/** "98765 43210" for a 10-digit number as typed; anything else is shown as the student typed it. */
export function phoneLine(typed: string): string {
  const digits = typed.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
  return digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : typed.trim()
}

const UNLOCK_TOKEN = 'bp.unlockToken'
const UNLOCK_EXPIRES = 'bp.unlockExpiresAt'

/**
 * Keeps the College Finder unlock token, when there is one: while phone codes are on, only an enquiry
 * with a confirmed number gets it, and one without must not wipe a token kept from before.
 * Storage may be off or full (private mode); that is fine.
 */
export function saveUnlock({ unlockToken: token, unlockExpiresAt: expiresAt }: EnquiryReceived) {
  if (!token || !expiresAt) return
  try {
    localStorage.setItem(UNLOCK_TOKEN, token)
    localStorage.setItem(UNLOCK_EXPIRES, expiresAt)
  } catch {
    // Not stored: the Finder will simply ask again.
  }
}

/** The kept unlock token, or null when there is none, it has run out or storage is off. */
export function readUnlock(): string | null {
  try {
    const token = localStorage.getItem(UNLOCK_TOKEN)
    const expires = Date.parse(localStorage.getItem(UNLOCK_EXPIRES) ?? '')
    return token && expires > Date.now() ? token : null
  } catch {
    return null
  }
}

/** Forgets a token the Finder no longer accepts. */
export function clearUnlock() {
  try {
    localStorage.removeItem(UNLOCK_TOKEN)
    localStorage.removeItem(UNLOCK_EXPIRES)
  } catch {
    // Storage is off: nothing was kept.
  }
}
