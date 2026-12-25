/*
  Menu, footer and tab bar data. Countries, states and their colleges come from
  GET /navigation/explore (see navigation.server.ts); labels and fixed links stay here, as the
  handoff says. Components only depend on the Navigation type below.

  Every item carries its real URL and a `published` flag. A fixed page is published when it is in
  FIXED_PAGES; a country or state page when the API says it has one (`hasPage`), which means staff
  published it and the country or state is live; a guide or site page (About, Contact, How we
  check, legal pages) when explore lists it in `guides[]` or `pages[]`; their addresses come from
  page-paths.ts. getNavigation() passes the result through publishedOnly(), so the menus, footer
  and tab bar never show an item whose page does not exist.
*/

import type { paths } from '../api/schema'
import type { CollegeCard } from './colleges'
import { GUIDES_PATH, legalSlugClash, pagePath, type FixedKind } from './page-paths'

/** GET /navigation/explore. */
export type ExploreResponse = paths['/navigation/explore']['get']['responses'][200]['content']['application/json']

export type NavItem = {
  label: string
  href: string
  published: boolean
}

export type ExploreCountry = NavItem & {
  /** Number of live colleges in the country; null = unknown, no count is shown. */
  total: number | null
  /** Short alert text, shown as a red mark (an NMC alert in the country). */
  alert?: { menu: string; mobile: string }
  /** Colleges shown in the desktop mega menu. */
  colleges: NavItem[]
  /** Colleges shown in the phone sheet (shorter list). */
  mobileColleges: NavItem[]
}

export type ExploreState = NavItem & {
  /** Number of live colleges in the state; null = unknown, no count is shown. */
  count: number | null
}

export type DropMenu = {
  id: string
  label: string
  title: string
  intro: string
  primary: NavItem
  columns: { title: string; items: NavItem[] }[]
  /** Shorter list shown in the phone sheet, followed by "See all". */
  mobileItems: NavItem[]
  seeAll: NavItem
}

export type Navigation = {
  explore: {
    abroadNote: string
    countries: ExploreCountry[]
    nextCountries: string[]
    indiaNote: string
    /** Ready Indian colleges, filled in by getNavigation() from GET /colleges/?kind=INDIA. */
    indiaColleges: NavItem[]
    states: ExploreState[]
    findColleges: NavItem
  }
  /** Slugs of the country and state pages that exist, for links in page bodies (usePlaceLink()). */
  pages: { countries: string[]; states: string[] }
  dropdowns: DropMenu[]
  tools: { icon: 'chart' | 'college' | 'scale' | 'book'; item: NavItem }[]
  about: NavItem
  contact: NavItem
  counsellingCall: NavItem
  whatsappExpert: NavItem
  footer: { title: string; items: NavItem[] }[]
  tabs: { icon: 'chart' | 'college' | 'book' | 'doc' | 'chat'; label: string; item: NavItem; talk?: boolean }[]
}

/* Fixed pages that are open to the public. Everything else with a fixed address stays unpublished.
   College pages are not listed here: a college from the API always has a page (collegeLink()).
   Country, state, guide and site pages are not listed either: they exist when the API says so. */
const FIXED_PAGES = new Set<string>(['/', '/neet-rank-predictor', '/colleges', '/news', '/privacy'])

/** True when the fixed page at this path exists, so links to it may be followed. */
export const isLive = (href: string) => FIXED_PAGES.has(href)

export const countryHref = (slug: string) => `/mbbs-abroad/${slug}`
export const stateHref = (slug: string) => `/neet-counselling/${slug}`

/** A link to a college page, for colleges that come from the API (they are always listed). */
export const collegeLink = (c: Pick<CollegeCard, 'slug' | 'name'>, label = c.name): NavItem => ({
  label,
  href: `/colleges/${c.slug}`,
  published: true,
})

function slugify(label: string) {
  return label
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

const item = (label: string, href: string): NavItem => ({ label, href, published: FIXED_PAGES.has(href) })

/** Columns of the "MBBS Destination" menu. A country not named here goes in the last column. */
const REGIONS: { title: string; slugs: string[] }[] = [
  { title: 'Central Asia', slugs: ['kazakhstan', 'kyrgyzstan', 'uzbekistan', 'tajikistan'] },
  { title: 'Europe', slugs: ['russia', 'georgia', 'armenia', 'poland', 'romania', 'hungary', 'slovakia'] },
  { title: 'Asia and more', slugs: [] },
]

/** Colleges each country shows in the phone sheet. */
const MOBILE_COLLEGES = 4
/** Coming-soon countries named in the menu's "Coming next" line (the design shows three). */
const NEXT_COUNTRIES = 3
/** Country pages named in the footer's "Study MBBS" column. */
const FOOTER_COUNTRIES = 3

const rankPredictor = item('Rank Predictor', '/neet-rank-predictor')
const collegeFinder = item('College Finder', '/college-finder')
const compare = item('Compare colleges', '/compare')
const news = item('News', '/news')

const NO_EXPLORE: ExploreResponse = { countries: [], comingSoon: [], states: [], guides: [], pages: [] }

/**
 * The whole navigation from the explore data (null = not available: no countries or states).
 * Before publishedOnly(): unpublished items are still in it.
 */
export function buildNavigation(data: ExploreResponse | null, indiaColleges: NavItem[] = []): Navigation {
  const explore = data ?? NO_EXPLORE
  const countryPages = explore.countries.filter((c) => c.hasPage)
  const statePages = explore.states.filter((s) => s.hasPage)

  // Guides and site pages: published exactly when explore lists them.
  const guideSlugs = new Set(explore.guides.map((g) => g.slug))
  const guide = (label: string, slug: string): NavItem => ({ label, href: pagePath('GUIDE', slug), published: guideSlugs.has(slug) })
  const sitePage = (kind: FixedKind, label: string): NavItem => ({
    label,
    href: pagePath(kind, ''),
    published: explore.pages.some((p) => p.kind === kind),
  })
  const guides: NavItem = { label: 'NEET guides', href: GUIDES_PATH, published: guideSlugs.size > 0 }
  const about = sitePage('ABOUT', 'About')
  const contact = sitePage('CONTACT', 'Contact')
  /** Published legal pages under their own titles, in staff order. Our own /privacy route wins over a "privacy" page. */
  const legalPages = explore.pages
    .filter((p) => p.kind === 'LEGAL' && legalSlugClash(p.slug) === null)
    .map((p): NavItem => ({ label: p.title, href: pagePath('LEGAL', p.slug), published: true }))

  const countryPage = (c: { slug: string; name: string }): NavItem => ({
    label: `MBBS in ${c.name}`,
    href: countryHref(c.slug),
    published: countryPages.some((p) => p.slug === c.slug),
  })
  /** State counselling pages. Menus list only these, never a state without a page. */
  const statePageItems = statePages.map((s): NavItem => ({ label: s.name, href: stateHref(s.slug), published: true }))

  const countries: ExploreCountry[] = explore.countries.map((c) => {
    const colleges = c.colleges.map((college) => collegeLink(college, college.shortName ?? college.name))
    return {
      ...countryPage(c),
      total: Number(c.liveCollegeCount),
      alert: c.nmcAlert ? { menu: 'NMC alert', mobile: 'Alert' } : undefined,
      colleges,
      mobileColleges: colleges.slice(0, MOBILE_COLLEGES),
    }
  })

  const regionOf = (slug: string) => {
    const i = REGIONS.findIndex((r) => r.slugs.includes(slug))
    return i === -1 ? REGIONS.length - 1 : i
  }
  const destinationColumns = REGIONS.map((r, i) => ({
    title: r.title,
    items: countryPages.filter((c) => regionOf(c.slug) === i).map(countryPage),
  }))

  return {
    explore: {
      abroadNote: 'Every college is listed in WDOMS. Alerts shown in red.',
      countries,
      nextCountries: explore.comingSoon.slice(0, NEXT_COUNTRIES).map((c) => c.name),
      indiaNote: 'Fees and closing ranks',
      indiaColleges,
      states: statePages.map((s, i) => ({ ...statePageItems[i], count: Number(s.liveCollegeCount) })),
      findColleges: { ...collegeFinder, label: 'Find my colleges' },
    },
    pages: { countries: countryPages.map((c) => c.slug), states: statePages.map((s) => s.slug) },

    dropdowns: [
      {
        id: 'dest',
        label: 'MBBS Destination',
        title: 'MBBS abroad',
        intro: 'Country guides with fees, NMC rules and the colleges we have checked.',
        primary: { ...collegeFinder, label: 'Find colleges for my rank' },
        columns: destinationColumns,
        mobileItems: countryPages.map(countryPage),
        seeAll: item('See all', '/mbbs-abroad'),
      },
      {
        id: 'ug',
        label: 'NEET UG 2026',
        title: 'NEET UG 2026',
        intro: 'Everything from the exam notice to counselling, checked against NTA and MCC notices.',
        primary: { ...rankPredictor, label: 'Check my likely rank' },
        columns: [
          {
            title: 'Exam info',
            items: [
              guide('NEET UG 2026 exam', 'neet-ug-2026'),
              guide('Exam dates', 'neet-ug-exam-dates'),
              guide('Exam pattern', 'neet-ug-exam-pattern'),
              guide('Syllabus', 'neet-ug-syllabus'),
              guide('Eligibility', 'neet-ug-eligibility'),
            ],
          },
          {
            title: 'Counselling',
            items: [guide('MCC All India Quota', 'mcc-all-india-quota'), ...statePageItems, news],
          },
          {
            title: 'Results and tools',
            items: [
              rankPredictor,
              collegeFinder,
              guide('Cut-off 2026', 'neet-ug-cut-off-2026'),
              guide('Result 2026', 'neet-ug-result-2026'),
              guide('Answer key', 'neet-ug-answer-key'),
              guide('Admit card', 'neet-ug-admit-card'),
              guide('Previous year papers', 'neet-ug-previous-year-papers'),
            ],
          },
        ],
        mobileItems: [
          guide('NEET UG 2026 exam', 'neet-ug-2026'),
          guide('Exam dates', 'neet-ug-exam-dates'),
          guide('Exam pattern', 'neet-ug-exam-pattern'),
          guide('Syllabus', 'neet-ug-syllabus'),
          guide('MCC All India Quota', 'mcc-all-india-quota'),
          ...statePageItems,
          news,
          rankPredictor,
          collegeFinder,
          guide('Cut-off 2026', 'neet-ug-cut-off-2026'),
          guide('Result 2026', 'neet-ug-result-2026'),
        ],
        seeAll: guide('See all', 'neet-ug'),
      },
      {
        id: 'pg',
        label: 'NEET PG 2026',
        title: 'NEET PG 2026',
        intro: 'Exam and counselling information for MBBS graduates going for MD, MS and diploma seats.',
        primary: { ...contact, label: 'Talk to a counsellor' },
        columns: [
          {
            title: 'Exam info',
            items: [
              guide('NEET PG 2026 exam', 'neet-pg-2026'),
              guide('Exam date', 'neet-pg-exam-date'),
              guide('Exam pattern', 'neet-pg-exam-pattern'),
              guide('Result', 'neet-pg-result'),
            ],
          },
          {
            title: 'Counselling',
            items: [
              guide('MCC NEET PG counselling', 'mcc-neet-pg-counselling'),
              ...['Maharashtra', 'Bihar', 'Karnataka', 'Uttar Pradesh', 'Madhya Pradesh', 'Rajasthan', 'West Bengal', 'Kerala'].map(
                (s) => guide(s, `neet-pg-counselling-${slugify(s)}`),
              ),
            ],
          },
          {
            title: 'Others',
            items: [
              guide('Admit card', 'neet-pg-admit-card'),
              guide('Syllabus', 'neet-pg-syllabus'),
              guide('Answer key', 'neet-pg-answer-key'),
              guide('Previous year papers', 'neet-pg-previous-year-papers'),
            ],
          },
        ],
        mobileItems: [
          guide('NEET PG 2026 exam', 'neet-pg-2026'),
          guide('Exam date', 'neet-pg-exam-date'),
          guide('Exam pattern', 'neet-pg-exam-pattern'),
          guide('Result', 'neet-pg-result'),
          guide('MCC NEET PG counselling', 'mcc-neet-pg-counselling'),
          guide('Maharashtra', 'neet-pg-counselling-maharashtra'),
          guide('Bihar', 'neet-pg-counselling-bihar'),
          guide('Karnataka', 'neet-pg-counselling-karnataka'),
          guide('Admit card', 'neet-pg-admit-card'),
          guide('Syllabus', 'neet-pg-syllabus'),
          guide('Answer key', 'neet-pg-answer-key'),
          guide('Previous year papers', 'neet-pg-previous-year-papers'),
        ],
        seeAll: guide('See all', 'neet-pg'),
      },
      {
        id: 'exams',
        label: 'Exams',
        title: 'Exams',
        intro: 'The entrance exams before MBBS and the licensing exams after it, in plain words.',
        primary: { ...contact, label: 'Talk to a counsellor' },
        columns: [
          {
            title: 'After MBBS abroad',
            items: [
              guide('FMGE: the screening test', 'fmge'),
              guide('FMGE dates and pass rates', 'fmge-dates-and-pass-rates'),
              guide('NExT: what changes', 'next-exam'),
              guide('Internship in India', 'internship-in-india'),
            ],
          },
          {
            title: 'Entrance exams',
            items: [guide('NEET UG', 'neet-ug'), guide('NEET PG', 'neet-pg'), guide('INI-CET', 'ini-cet')],
          },
          {
            title: 'Help',
            items: [
              guide('How to prepare', 'how-to-prepare'),
              guide('Mock tests', 'mock-tests'),
              guide('Previous year papers', 'previous-year-papers'),
            ],
          },
        ],
        mobileItems: [
          guide('FMGE: the screening test', 'fmge'),
          guide('FMGE dates and pass rates', 'fmge-dates-and-pass-rates'),
          guide('NExT: what changes', 'next-exam'),
          guide('Internship in India', 'internship-in-india'),
          guide('NEET UG', 'neet-ug'),
          guide('NEET PG', 'neet-pg'),
          guide('INI-CET', 'ini-cet'),
          guide('How to prepare', 'how-to-prepare'),
          guide('Mock tests', 'mock-tests'),
          guide('Previous year papers', 'previous-year-papers'),
        ],
        seeAll: guide('See all', 'exams'),
      },
    ],

    tools: [
      { icon: 'chart', item: rankPredictor },
      { icon: 'college', item: collegeFinder },
      { icon: 'scale', item: compare },
      { icon: 'book', item: guides },
    ],
    about,
    contact,
    counsellingCall: { ...contact, label: 'Free counselling call' },
    whatsappExpert: { ...contact, label: 'WhatsApp an expert' },

    footer: [
      {
        title: 'Tools',
        items: [{ ...rankPredictor, label: 'NEET Rank Predictor' }, collegeFinder, compare],
      },
      {
        title: 'Study MBBS',
        items: [
          ...countryPages.slice(0, FOOTER_COUNTRIES).map(countryPage),
          item('NEET counselling by state', '/neet-counselling'),
          news,
          item('All countries', '/mbbs-abroad'),
        ],
      },
      {
        title: 'About',
        items: [
          { ...about, label: 'About us' },
          sitePage('HOW_WE_CHECK', 'How we check colleges'),
          contact,
          item('Privacy policy', '/privacy'),
          ...legalPages,
        ],
      },
    ],

    tabs: [
      { icon: 'chart', label: 'Rank', item: rankPredictor },
      { icon: 'college', label: 'Colleges', item: collegeFinder },
      { icon: 'book', label: 'Guides', item: guides },
      { icon: 'doc', label: 'News', item: news },
      { icon: 'chat', label: 'Talk to us', item: contact, talk: true },
    ],
  }
}

/** Navigation before launch: no menus, tabs or footer columns, because the pages they list are not open yet. */
export const CLOSED_NAVIGATION: Navigation = {
  ...buildNavigation(null),
  dropdowns: [],
  tools: [],
  footer: [],
  tabs: [],
}

type Explore = Navigation['explore']

/**
 * "Study abroad" has something to show: a live country with a page or with a listed college. The
 * whole block (heading, WDOMS line, "Coming next") is shown only then.
 */
export const hasAbroad = (explore: Explore) =>
  explore.countries.some((c) => c.published || c.colleges.some((college) => college.published))
/** "Study in India" has something to show: listed colleges, a state page or the finder. */
export const hasIndia = (explore: Explore) =>
  explore.indiaColleges.length > 0 || explore.states.length > 0 || explore.findColleges.published
/** The "Explore colleges" menu has something to show. */
export const hasExplore = (explore: Explore) => hasAbroad(explore) || hasIndia(explore)

const published = (items: NavItem[]) => items.filter((i) => i.published)

/**
 * The menus as visitors see them: every unpublished item is left out, and so is a group that
 * ends up empty (a country with no listed colleges and no page, a menu column, a whole menu,
 * a footer column). Single links (about, contact, a menu's primary button, "See all"…) keep
 * their place in the type; the components render them only when they are published.
 */
export function publishedOnly(nav: Navigation): Navigation {
  const countries = nav.explore.countries
    .map((c) => ({ ...c, colleges: published(c.colleges), mobileColleges: published(c.mobileColleges) }))
    .filter((c) => c.published || c.colleges.length > 0)
  const dropdowns = nav.dropdowns
    .map((menu) => ({
      ...menu,
      columns: menu.columns
        .map((col) => ({ ...col, items: published(col.items) }))
        .filter((col) => col.items.length > 0),
      mobileItems: published(menu.mobileItems),
    }))
    .filter((menu) => menu.primary.published || menu.columns.length > 0 || menu.mobileItems.length > 0)
  return {
    ...nav,
    explore: {
      ...nav.explore,
      countries,
      indiaColleges: published(nav.explore.indiaColleges),
      states: nav.explore.states.filter((s) => s.published),
    },
    dropdowns,
    tools: nav.tools.filter((t) => t.item.published),
    footer: nav.footer
      .map((col) => ({ ...col, items: published(col.items) }))
      .filter((col) => col.items.length > 0),
    // The talk tab stays: TabBar falls back to a call or WhatsApp link while /contact is not published.
    tabs: nav.tabs.filter((t) => t.item.published || t.talk),
  }
}
