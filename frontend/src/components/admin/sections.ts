import type { paths } from '../../api/schema'

export type StaffUser =
  paths['/admin/auth/me']['get']['responses'][200]['content']['application/json']['user']
export type Role = StaffUser['role']

export type AdminSection = { label: string; href?: string }

/** The news review queue; the sidebar shows how many notices wait next to it. */
export const NEWS_HREF = '/admin/news'
/** Student enquiries: COUNSELLOR and ADMIN only (an EDITOR gets 403 from the API). The sidebar shows the new count. */
export const ENQUIRIES_HREF = '/admin/enquiries'

/**
 * Admin sections and who may use them. ADMIN always sees everything. No href = coming soon.
 * `roles` may read and write; `readRoles` may only read (the menu shows it to both).
 */
const SECTIONS: (AdminSection & { roles: Role[]; readRoles?: Role[] })[] = [
  { label: 'Enquiries', href: ENQUIRIES_HREF, roles: ['COUNSELLOR'] },
  { label: 'Colleges', href: '/admin/colleges', roles: ['EDITOR'] },
  { label: 'Exchange rates', href: '/admin/fx-rates', roles: ['EDITOR'] },
  { label: 'Bulk upload', href: '/admin/imports', roles: ['EDITOR'] },
  // A COUNSELLOR may read the states and their counselling pages, not change them.
  { label: 'States', href: '/admin/states', roles: ['EDITOR'], readRoles: ['COUNSELLOR'] },
  { label: 'Countries', href: '/admin/countries', roles: ['EDITOR'] },
  // The API lets every staff role read pages; this screen is for writers only.
  { label: 'Pages & guides', href: '/admin/pages', roles: ['EDITOR'] },
  { label: 'Sources', href: '/admin/sources', roles: ['EDITOR'] },
  { label: 'NMC notices', href: '/admin/nmc-notices', roles: ['EDITOR'] },
  { label: 'Counselling bodies', href: '/admin/counselling-bodies', roles: ['EDITOR'], readRoles: ['COUNSELLOR'] },
  { label: 'NEET data', href: '/admin/neet', roles: ['EDITOR'] },
  { label: 'News review', href: NEWS_HREF, roles: ['COUNSELLOR', 'EDITOR'] },
  { label: 'News sources', href: '/admin/news/sources', roles: ['EDITOR'] },
  { label: 'Staff', href: '/admin/users', roles: [] },
  { label: 'Home page', href: '/admin/homepage', roles: [] },
  { label: 'Settings', href: '/admin/settings', roles: [] },
  { label: 'Disclaimers', href: '/admin/disclaimers', roles: [] },
  { label: 'Audit log', href: '/admin/audit-logs', roles: [] },
]

const writes = (role: Role, s: (typeof SECTIONS)[number]) => role === 'ADMIN' || s.roles.includes(role)
const reads = (role: Role, s: (typeof SECTIONS)[number]) => writes(role, s) || Boolean(s.readRoles?.includes(role))

export function sectionsFor(role: Role): AdminSection[] {
  return SECTIONS.filter((s) => reads(role, s)).map(({ label, href }) => ({
    label,
    href,
  }))
}

/** Whether a role may open the section at `href` (the same rule as the menu). */
export const canOpen = (role: Role, href: string) => SECTIONS.some((s) => s.href === href && reads(role, s))

/** Whether a role may add, change or delete in the section at `href`. */
export const canWrite = (role: Role, href: string) => SECTIONS.some((s) => s.href === href && writes(role, s))
