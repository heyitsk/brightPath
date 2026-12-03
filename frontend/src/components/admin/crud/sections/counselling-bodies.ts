import { adminApi } from '../../../../api/client.browser'
import { handleApiError, safeCall } from '../../../../api/errors'
import type { paths } from '../../../../api/schema'
import { defineResource } from '../define'
import type { ApiCall, ReqBody } from '../types'

type Body = paths['/admin/counselling-bodies']['get']['responses'][200]['content']['application/json']['items'][number]
type Create = ReqBody<paths['/admin/counselling-bodies']['post']>
type Update = ReqBody<paths['/admin/counselling-bodies/{id}']['patch']>

const LEVEL_LABEL: Record<Body['level'], string> = { CENTRAL: 'Central (all India)', STATE: 'State' }

/** The API has no GET by id: find the body in the list (a short one: MCC and the states). */
async function getOne(id: string): ApiCall {
  const result = await adminApi.GET('/admin/counselling-bodies')
  if (!result.data) return result
  const counsellingBody = result.data.items.find((b) => b.id === id)
  if (!counsellingBody) {
    return {
      error: { error: { code: 'NOT_FOUND', message: 'This counselling body was deleted or does not exist.', requestId: '' } },
      response: new Response(null, { status: 404 }),
    }
  }
  return { data: { counsellingBody }, response: result.response }
}

export const counsellingBodies = defineResource<Body>({
  key: 'counselling-bodies',
  title: 'Counselling bodies',
  singular: 'counselling body',
  recordKey: 'counsellingBody',
  label: (r) => `${r.name} (${r.code})`,
  lookups: {
    states: async () => {
      const result = await safeCall(adminApi.GET('/admin/states'))
      if (!('data' in result) || !result.data) {
        const failure = handleApiError(result)
        throw new Response(failure.formError, { status: failure.status || 503 })
      }
      return result.data.items.map((s) => ({ value: s.id, label: s.name }))
    },
  },
  columns: [
    { header: 'Name', primary: true, cell: (r) => r.name },
    { header: 'Code', cell: (r) => r.code },
    { header: 'Level', cell: (r) => LEVEL_LABEL[r.level] },
    { header: 'State', cell: (r) => r.state?.name ?? '-' },
    { header: 'Closing ranks', cell: (r) => String(Number(r.closingRankCount)) },
    { header: 'Website', hideSm: true, cell: (r) => r.website ?? '-' },
  ],
  fields: [
    { name: 'code', label: 'Code', kind: 'text', required: true, maxLength: 30, hint: '2 to 30 letters, digits or hyphens, e.g. MCC or UP-DGME. Bulk uploads use it in the "Counselling body" column.' },
    { name: 'name', label: 'Name', kind: 'text', required: true, maxLength: 200 },
    {
      name: 'level',
      label: 'Level',
      kind: 'select',
      required: true,
      options: [
        { value: 'CENTRAL', label: LEVEL_LABEL.CENTRAL },
        { value: 'STATE', label: LEVEL_LABEL.STATE },
      ],
    },
    {
      name: 'stateId',
      label: 'State',
      kind: 'select',
      nullable: true,
      lookup: 'states',
      value: (r) => (r as Body).state?.id,
      hint: 'Required for a state body. Leave empty for a central one.',
    },
    { name: 'website', label: 'Official website', kind: 'text', nullable: true, maxLength: 2000, hint: 'Starting with https://.' },
  ],
  filters: [],
  api: {
    list: () => adminApi.GET('/admin/counselling-bodies'),
    get: (id) => getOne(id),
    create: (body) => adminApi.POST('/admin/counselling-bodies', { body: body as Create }),
    update: (id, body) => adminApi.PATCH('/admin/counselling-bodies/{id}', { params: { path: { id } }, body: body as Update }),
    remove: (id) => adminApi.DELETE('/admin/counselling-bodies/{id}', { params: { path: { id } } }),
  },
})
