import { adminApi } from '../../../api/client.browser'
import { safeCall } from '../../../api/errors'
import type { Opt } from '../crud/types'
import type { ChannelName, DeliveryStatus, EnquirySource, EnquiryStatus, StaffOptions } from './types'

/** Whole numbers arrive as string | number. */
export const n = (v: string | number | null | undefined) => Number(v ?? 0)

export const STATUS_LABEL: Record<EnquiryStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  CALLBACK_SCHEDULED: 'Call back scheduled',
  CLOSED_WON: 'Won',
  CLOSED_LOST: 'Lost',
  SPAM: 'Spam',
}
export const STATUSES = Object.keys(STATUS_LABEL) as EnquiryStatus[]
export const isStatus = (v: unknown): v is EnquiryStatus => STATUSES.includes(v as EnquiryStatus)
export const STATUS_OPTIONS: Opt[] = STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))

export const SOURCE_LABEL: Record<EnquirySource, string> = {
  HEADER_CTA: 'Home / header',
  CONTACT: 'Contact page',
  PREDICTOR: 'Rank predictor',
  COLLEGE_PAGE: 'College page',
  COUNTRY_PAGE: 'Country page',
  STATE_PAGE: 'State page',
  COMPARE: 'Compare',
  FINDER_UNLOCK: 'College Finder',
  FINDER: 'College Finder (call back)',
  HOME: 'Home page',
}

export const CHANNEL_LABEL: Record<ChannelName, string> = { GOOGLE_SHEET: 'Sheet', EMAIL: 'Email' }
export const DELIVERY_LABEL: Record<DeliveryStatus, string> = { PENDING: 'waiting', SENT: 'sent', FAILED: 'failed' }

/* ---------------------------------------------------------------------------------------------
   Who an enquiry can be assigned to. The ONE source for the detail page's dropdown and the
   list's "Assigned to" filter. GET /admin/staff-options (API 0.25.0) gives COUNSELLOR and ADMIN
   every active staff member. If it cannot be read (a failed call), the choices fall back to
   Nobody, Me and the current assignee.
   --------------------------------------------------------------------------------------------- */

type Person = { id: string; name: string }

/** Active staff who can be assigned (the API lists only active accounts), or null when the list could not be read. */
export async function loadAssignableStaff(): Promise<Opt[] | null> {
  const result = await safeCall(adminApi.GET('/admin/staff-options'))
  const data = (result as { data?: StaffOptions }).data
  if (!result.response.ok || !data) return null
  return data.items.map((u) => ({ value: u.id, label: u.name }))
}

/** The fallback when the staff list could not be read: me, and whoever has it now. */
function knownPeople(me: Person, current: Person | null): Opt[] {
  const people = [{ value: me.id, label: `${me.name} (me)` }]
  if (current && current.id !== me.id) people.push({ value: current.id, label: current.name })
  return people
}

/** Label of the empty choice in the "Assigned to" select; its value '' is sent as null. */
export const NOBODY = 'Nobody'

/** The people offered by "Assigned to" on one enquiry (the select adds NOBODY first). */
export function assigneeChoices(args: { staff: Opt[] | null; me: Person; current: Person | null }): Opt[] {
  const { staff, me, current } = args
  const people = staff ? staff.map((o) => (o.value === me.id ? { ...o, label: `${o.label} (me)` } : o)) : knownPeople(me, current)
  // Someone assigned earlier who has since left still shows, so the select never misstates it.
  if (current && !people.some((o) => o.value === current.id)) people.push({ value: current.id, label: current.name })
  return people
}

/** The list's "Assigned to" filter: the API takes `me`, `none` or a staff id. '' means anyone. */
export function assigneeFilterChoices(args: { staff: Opt[] | null; me: Person }): Opt[] {
  const { staff, me } = args
  const others = (staff ?? []).filter((o) => o.value !== me.id)
  return [
    { value: '', label: 'Anyone' },
    { value: 'me', label: 'Assigned to me' },
    { value: 'none', label: 'Unassigned' },
    ...others,
  ]
}
