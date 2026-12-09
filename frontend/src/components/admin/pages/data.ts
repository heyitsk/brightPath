import { adminApi } from '../../../api/client.browser'
import type { paths } from '../../../api/schema'
import { KIND_LABEL, PAGE_KINDS, type PageKind } from '../../../data/page-paths'
import { loadOrThrow } from '../crud/runtime'
import type { Opt } from '../crud/types'

type Json<T> = T extends { content: { 'application/json': infer J } } ? J : never

/** GET /admin/pages/{id}: the page as saved, `missing[]` (what publishing still needs) and `faqs[]` (guides). */
export type AdminPage = Json<paths['/admin/pages/{id}']['get']['responses'][200]>
export type PageRecord = AdminPage['page']
export type PageList = Json<paths['/admin/pages']['get']['responses'][200]>
export type PageListItem = PageList['items'][number]
export type PageStatus = PageRecord['status']
export type CreateBody = paths['/admin/pages']['post']['requestBody']['content']['application/json']
export type PatchBody = paths['/admin/pages/{id}']['patch']['requestBody']['content']['application/json']

/** The section's address; every page of it starts here. */
export const PAGES_HREF = '/admin/pages'

export const KIND_OPTIONS: Opt[] = PAGE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))
export const isKind = (v: unknown): v is PageKind => PAGE_KINDS.includes(v as PageKind)

export const STATUS_OPTIONS: Opt[] = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'PUBLISHED', label: 'Published' },
]
export const isStatus = (v: unknown): v is PageStatus => v === 'DRAFT' || v === 'PUBLISHED'

export function loadPage(id: string) {
  return loadOrThrow<AdminPage>(adminApi.GET('/admin/pages/{id}', { params: { path: { id } } }))
}

/** A page that was never published can be deleted; once published (even if unpublished since) it cannot. */
export const canDelete = (page: PageRecord) => !page.slugLocked
