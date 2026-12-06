/*
  SAMPLE NAVIGATION DATA.
  The backend has no navigation endpoint yet (GET /navigation/explore is planned for
  phase 7). Until then the menus use the labels from the v3 menu previews, and
  getNavigation() in navigation.server.ts fills in the college counts and lists from
  GET /colleges/. Components only depend on the Navigation type below.

  Every item carries its real future URL and a `published` flag. getNavigation() passes the
  data through publishedOnly() below, so the menus, footer and tab bar never show an item whose
  page does not exist yet. The items stay here and come back when their `published` flips.
*/

import { PLACE_PAGES_LIVE } from '../features'
import type { CollegeCard } from './colleges'
import { SAMPLE_COUNTRY_SLUGS } from './countries'
import { SAMPLE_STATE_PAGES, SAMPLE_STATE_SLUGS } from './states'

export type NavItem = {
  label: string
  href: string
  published: boolean
}

export type ExploreCountry = NavItem & {
  /** Number of published colleges in the country; null = unknown, no count is shown. */
  total: number | null
  /** Short alert text, shown as a red mark (e.g. NMC alert on some colleges). */
  alert?: { menu: string; mobile: string }
  /** Colleges shown in the desktop mega menu. */
  colleges: NavItem[]
  /** Colleges shown in the phone sheet (shorter list). */
  mobileColleges: NavItem[]
}

export type ExploreState = NavItem & {
  /** Number of published colleges in the state; null = unknown, no count is shown. */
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
  dropdowns: DropMenu[]
  tools: { icon: 'chart' | 'college' | 'scale' | 'book'; item: NavItem }[]
  about: NavItem
  contact: NavItem
  counsellingCall: NavItem
  whatsappExpert: NavItem
  footer: { title: string; items: NavItem[] }[]
  tabs: { icon: 'chart' | 'college' | 'book' | 'doc' | 'chat'; label: string; item: NavItem; talk?: boolean }[]
}

/* Pages that are open to the public. Everything else stays unpublished. College pages are not
   listed here: a college from the API always has a page, so its link is built with collegeLink().
   Country and state pages count only while PLACE_PAGES_LIVE is on (see features.ts). */
const LIVE = new Set<string>([
  '/',
  '/neet-rank-predictor',
  '/news',
  '/privacy',
  ...(PLACE_PAGES_LIVE
    ? [
        ...SAMPLE_COUNTRY_SLUGS.map((slug) => `/mbbs-abroad/${slug}`),
        ...SAMPLE_STATE_SLUGS.map((slug) => `/neet-counselling/${slug}`),
      ]
    : []),
])

/** True when the page at this path exists, so links to it may be followed. */
export const isLive = (href: string) => LIVE.has(href)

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

function item(label: string, href: string): NavItem {
  return { label, href, published: LIVE.has(href) }
}
const college = (label: string, slug = slugify(label)) => item(label, `/colleges/${slug}`)
const country = (name: string) => item(`MBBS in ${name}`, `/mbbs-abroad/${slugify(name.replace(/^the /, ''))}`)
/** States that have a counselling page. Menus list only these, never a state without a page. */
const states = () => SAMPLE_STATE_PAGES.map((s) => item(s.name, `/neet-counselling/${s.slug}`))
const guide = (label: string, slug = slugify(label)) => item(label, `/neet/${slug}`)

const rankPredictor = item('Rank Predictor', '/neet-rank-predictor')
const collegeFinder = item('College Finder', '/college-finder')
const compare = item('Compare colleges', '/compare')
const guides = item('NEET guides', '/neet')
const about = item('About', '/about')
const news = item('News', '/news')
const contact = item('Contact', '/contact')

function exploreCountry(
  name: string,
  colleges: NavItem[],
  mobileCount: number,
  alert?: ExploreCountry['alert'],
): ExploreCountry {
  return {
    ...country(name),
    // Filled in by getNavigation() from GET /colleges/.
    total: null,
    alert,
    colleges,
    mobileColleges: colleges.slice(0, mobileCount),
  }
}

export const SAMPLE_NAVIGATION: Navigation = {
  explore: {
    abroadNote: 'Every college is listed in WDOMS. Alerts shown in red.',
    countries: [
      exploreCountry(
        'Russia',
        [
          college('Sechenov University, Moscow', 'sechenov-university'),
          college('Pirogov Russian National Research Medical University'),
          college('Kazan Federal University'),
          college('Kazan State Medical University'),
          college('Bashkir State Medical University'),
          college('Pavlov First St Petersburg State Medical University'),
        ],
        4,
      ),
      exploreCountry(
        'Georgia',
        [
          college('Tbilisi State Medical University'),
          college('David Tvildiani Medical University'),
          college('Batumi Shota Rustaveli State University'),
          college('University of Georgia, School of Health Sciences', 'university-of-georgia'),
          college('New Vision University'),
        ],
        4,
      ),
      exploreCountry(
        'Kazakhstan',
        [
          college('Asfendiyarov Kazakh National Medical University'),
          college('Astana Medical University'),
          college('Karaganda Medical University'),
          college('Semey Medical University'),
          college('Al-Farabi Kazakh National University'),
        ],
        4,
      ),
      exploreCountry(
        'Kyrgyzstan',
        [
          college('Kyrgyz State Medical Academy'),
          college('Osh State University'),
          college('Kyrgyz-Russian Slavic University'),
          college('International School of Medicine'),
          college('Asian Medical Institute'),
        ],
        4,
      ),
      exploreCountry(
        'Uzbekistan',
        [
          college('Tashkent State Medical University'),
          college('Samarkand State Medical University'),
          college('Bukhara State Medical Institute'),
          college('Andijan State Medical Institute'),
        ],
        4,
        { menu: 'NMC alert on some colleges', mobile: 'Alert' },
      ),
    ],
    nextCountries: ['Philippines', 'Nepal', 'Bangladesh'],
    indiaNote: 'Fees and closing ranks',
    indiaColleges: [],
    // Filled in by getNavigation() from GET /colleges/.
    states: states().map((s) => ({ ...s, count: null })),
    findColleges: { ...collegeFinder, label: 'Find my colleges' },
  },

  dropdowns: [
    {
      id: 'dest',
      label: 'MBBS Destination',
      title: 'MBBS abroad',
      intro: 'Country guides with fees, NMC rules and the colleges we have checked.',
      primary: { ...collegeFinder, label: 'Find colleges for my rank' },
      columns: [
        {
          title: 'Central Asia',
          items: ['Kazakhstan', 'Kyrgyzstan', 'Uzbekistan', 'Tajikistan'].map(country),
        },
        {
          title: 'Europe',
          items: ['Russia', 'Georgia', 'Armenia', 'Poland', 'Romania', 'Hungary', 'Slovakia'].map(country),
        },
        {
          title: 'Asia and more',
          items: ['Nepal', 'Bangladesh', 'the Philippines', 'China', 'Vietnam', 'the Caribbean'].map(country),
        },
      ],
      mobileItems: [
        'Kazakhstan', 'Kyrgyzstan', 'Uzbekistan', 'Tajikistan', 'Russia', 'Georgia',
        'Armenia', 'Poland', 'Nepal', 'Bangladesh', 'the Philippines', 'China',
      ].map(country),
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
          items: [
            guide('MCC All India Quota', 'mcc-all-india-quota'),
            ...states(),
            news,
          ],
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
        ...states(),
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
        country('Russia'),
        country('Kazakhstan'),
        country('Georgia'),
        item('NEET counselling by state', '/neet-counselling'),
        news,
        item('All countries', '/mbbs-abroad'),
      ],
    },
    {
      title: 'About',
      items: [
        { ...about, label: 'About us' },
        item('How we check colleges', '/about#how-we-check'),
        contact,
        item('Privacy policy', '/privacy'),
        item('Terms', '/terms'),
        item('Grievance officer', '/contact#grievance'),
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

/** Navigation before launch: no menus, tabs or footer columns, because the pages they list are not open yet. */
export const CLOSED_NAVIGATION: Navigation = {
  ...SAMPLE_NAVIGATION,
  explore: { ...SAMPLE_NAVIGATION.explore, countries: [], nextCountries: [], indiaColleges: [], states: [] },
  dropdowns: [],
  tools: [],
  footer: [],
  tabs: [],
}

type Explore = Navigation['explore']

/**
 * "Study abroad" has something to show: a live abroad college, or a published country page.
 * While PLACE_PAGES_LIVE is off no country page is published, so the whole block (heading,
 * WDOMS line, "Coming next") is shown only when at least one abroad college is listed.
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
      // "Coming next" names countries whose pages are not open, so it waits for PLACE_PAGES_LIVE.
      nextCountries: PLACE_PAGES_LIVE ? nav.explore.nextCountries : [],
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
