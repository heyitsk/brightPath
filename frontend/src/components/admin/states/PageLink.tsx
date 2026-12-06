import { Link, useRouteLoaderData } from 'react-router'
import type { clientLoader as layoutLoader } from '../../../routes/admin/layout'
import { canWrite } from '../sections'

/** Link to the state's counselling page editor: "View page" for a role that may only read it. */
export function PageLink({ id }: { id: string }) {
  const role = useRouteLoaderData<typeof layoutLoader>('routes/admin/layout')?.user.role
  return <Link to={`/admin/states/${id}/page`}>{role && canWrite(role, '/admin/states') ? 'Edit page' : 'View page'}</Link>
}
