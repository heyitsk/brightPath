import { adminApi } from '../../../api/client.browser'
import { handleApiError, safeCall, type ApiFailure } from '../../../api/errors'
import type { Action, Batch, Counts, UploadKind } from './types'

/** Whole numbers arrive as string | number. */
export const n = (v: string | number | null | undefined) => Number(v ?? 0)

export const when = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}

export const KINDS: { value: UploadKind; label: string; hint: string }[] = [
  {
    value: 'COLLEGES',
    label: 'Colleges',
    hint: 'A list of colleges in India or abroad, each with its total course fee (columns "Total fee" and "Fee currency"; INR if empty for Indian colleges). To mark an Indian college ready, also fill "Description", "NMC recognised" (Yes or No), "NMC checked on", "Source link" and "Source checked on". A foreign college needs the description and source too, plus the "WDOMS" and "NMC 2021" columns in the template. New colleges start as drafts; stored details are never overwritten, except the fee, which a new upload replaces.',
  },
  {
    value: 'CLOSING_RANKS',
    label: 'Closing ranks',
    hint: 'Indian colleges only. One row per college, year, counselling body, quota, category, PwD and round. A row replaces the stored rank for the same combination. Category may be left empty for seats open to all; the round may be "Special stray".',
  },
]

export const isKind = (v: unknown): v is UploadKind => KINDS.some((k) => k.value === v)

export const KIND_LABEL: Record<Batch['kind'], string> = {
  COLLEGES: 'Colleges',
  FEES: 'Fees (old, year by year)',
  CLOSING_RANKS: 'Closing ranks',
  MOCK_SAMPLE: 'Sample',
}

export const STATUS_LABEL: Record<Batch['status'], string> = {
  UPLOADED: 'Uploaded',
  VALIDATED: 'Waiting to save',
  COMMITTED: 'Saved',
  FAILED: 'Failed',
}

export const ACTION_LABEL: Record<Action, string> = {
  CREATE: 'New',
  UPDATE: 'Updated',
  UNCHANGED: 'Unchanged',
  SKIP: 'Skipped',
  ERROR: 'Error',
}

/** What saving wrote, by the keys the API uses. `colleges` means something different per kind. */
const RESULT_LABEL: Record<string, string> = {
  created: 'New',
  updated: 'Updated',
  colleges: 'Colleges re-priced',
  sourcesCreated: 'Sources added',
  feesSet: 'Fees set',
  sourcesLinked: 'Sources linked',
}
const RESULT_LABEL_BY_KIND: Partial<Record<Batch['kind'], Record<string, string>>> = {
  CLOSING_RANKS: { colleges: 'Colleges with changed ranks' },
}
export const resultLabel = (kind: Batch['kind'], key: string) => RESULT_LABEL_BY_KIND[kind]?.[key] ?? RESULT_LABEL[key] ?? key

export type Show = 'all' | 'errors' | 'warnings' | 'changes'
export const SHOWS: { key: Show; label: string; action?: Action }[] = [
  { key: 'all', label: 'All rows' },
  { key: 'errors', label: 'Errors', action: 'ERROR' },
  { key: 'warnings', label: 'Warnings' },
  { key: 'changes', label: 'Changes', action: 'UPDATE' },
]
export const parseShow = (v: string | null): Show => SHOWS.find((s) => s.key === v)?.key ?? 'all'

/** One line summary of row counts, e.g. "3 new · 1 updated · 2 errors". */
export function countsLine(c: Counts | null): string {
  if (!c) return '—'
  const parts = [
    [n(c.CREATE), 'new'],
    [n(c.UPDATE), 'updated'],
    [n(c.UNCHANGED), 'unchanged'],
    [n(c.SKIP), 'skipped'],
    [n(c.ERROR), n(c.ERROR) === 1 ? 'error' : 'errors'],
  ] as const
  const shown = parts.filter(([v]) => v > 0).map(([v, l]) => `${v} ${l}`)
  return shown.length > 0 ? shown.join(' · ') : 'No rows'
}

/** "You" for the signed-in staff member, else the uploader's name from the API. */
export function whoLabel(batch: Pick<Batch, 'createdById' | 'createdByName'>, meId: string | undefined): string {
  if (batch.createdById && batch.createdById === meId) return 'You'
  return batch.createdByName ?? 'Unknown'
}

export const PAGE = 100

/** Fetches a CSV template with the session cookie and saves it as a file. Throws a redirect on 401. */
export async function downloadTemplate(kind: UploadKind): Promise<ApiFailure | null> {
  const result = await safeCall(
    adminApi.GET('/admin/imports/templates/{kind}', { params: { path: { kind } }, parseAs: 'blob' }),
  )
  const blob = (result as { data?: unknown }).data
  if (!result.response.ok || !(blob instanceof Blob)) return handleApiError(result)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${kind.toLowerCase().replace(/_/g, '-')}-template.csv`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return null
}
