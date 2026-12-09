import { Fragment, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { apiFor, type ServerApi } from '../api/client.server'
import { safeCall } from '../api/errors'
import type { paths } from '../api/schema'
import { siteConfigContext } from '../api/site-config.server'
import { Icon } from '../components/Icon'
import { CollegeMarks, CollegeRecord } from '../components/college/CollegeRecord'
import { collegePlace, feesChecked, isIndia } from '../components/college/college-data'
import { isValidScore, num, PATH } from '../components/rank/labels'
import { GuideList } from '../components/pages/GuideList'
import { MenuLink } from '../components/site/MenuLink'
import { FaqList } from '../components/shared/FaqList'
import { HERO_DEFAULT } from '../components/shared/home'
import { checkedOn, formatDate, formatInrShort, formatNumber } from '../components/shared/format'
import { placeName, publicDateLine } from '../components/shared/news'
import { useSiteConfig } from '../components/site/config'
import { HOME_SOURCE } from '../components/site/enquiry'
import { TalkToCounsellor } from '../components/site/TalkToCounsellor'
import { getCollege, type CollegeCard } from '../data/colleges'
import { collegeLink, countryHref, stateHref } from '../data/navigation'
import { latestNews, type NewsCard } from '../data/news'
import { GUIDES_PATH } from '../data/page-paths'
import type { GuideCard } from '../data/pages.server'
import homeStyles from '../styles/pages/home.css?url'
import type { Route } from './+types/home'

export const links: Route.LinksFunction = () => [{ rel: 'stylesheet', href: homeStyles }]

export const meta: Route.MetaFunction = () => [
  { title: 'NEET score to likely rank and colleges you can get | MBBS in India' },
  {
    name: 'description',
    content:
      'See your likely All-India NEET rank from official NTA results, then MBBS colleges in India that fit your rank, with full fees checked against official sources.',
  },
]

/** College cards on the home page. */
const COLLEGES_SHOWN = 6
/** Guides on the home page, the first ones in the staff's order. */
const GUIDES_SHOWN = 6
/** Rows in each destination column (the admin can feature at most 8 countries). */
const DESTINATIONS_SHOWN = 8
/** The numbers strip shows a count only once it is big enough to mean something to a parent. */
const MIN_COLLEGES_SHOWN = 50
const MIN_NOTICES_SHOWN = 20
/** Fewer numbers than this and the strip is left out. */
const MIN_STATS = 2

/** Real, checked facts about one college for "Every fact carries its stamp". Every date comes from the API. */
type StampFacts = {
  college: { slug: string; name: string }
  /** NMC recognition check date, only for a recognised college with a recorded date. */
  recognisedOn: string | null
  fees: { totalInr: number; checkedOn: string } | null
  nmc: { alert: true; noticeOn: string | null } | { alert: false; checkedOn: string } | null
}

/** The stamp facts of an Indian college, or null when it has none with a real date (or the call fails). */
async function stampFacts(api: ServerApi, slug: string): Promise<StampFacts | null> {
  const college = await getCollege(api, slug).catch(() => null)
  if (!college || !isIndia(college)) return null
  const recognitionDate =
    college.india.nmcRecognitionCheckedAt ?? college.sources.find((s) => s.purpose === 'NMC_RECOGNITION')?.checkedAt ?? null
  const feesOn = feesChecked(college.fees)
  const { nmc } = college
  const facts: StampFacts = {
    college: { slug: college.slug, name: college.name },
    recognisedOn: college.india.nmcRecognised === true ? recognitionDate : null,
    fees: college.totalCourseFeeInr != null && feesOn ? { totalInr: Number(college.totalCourseFeeInr), checkedOn: feesOn } : null,
    nmc:
      nmc.alert !== 'NONE'
        ? { alert: true, noticeOn: nmc.notices[0]?.publishedAt ?? null }
        : nmc.checkedAt
          ? { alert: false, checkedOn: nmc.checkedAt }
          : null,
  }
  return facts.recognisedOn || facts.fees || facts.nmc ? facts : null
}

/** One row of "MBBS abroad" or "MBBS in India": always a country or state that has a published page. */
type Destination = {
  href: string
  code: string
  name: string
  /** Real facts only (college count, counselling body); empty parts are left out. */
  meta: string[]
  nmcAlert: boolean
}

type CountryItem = paths['/countries']['get']['responses'][200]['content']['application/json']['items'][number]
type StateItem = paths['/counselling/states']['get']['responses'][200]['content']['application/json']['items'][number]

const collegeCount = (n: number | string) => {
  const count = Number(n)
  if (!(count > 0)) return null
  return count === 1 ? '1 college' : `${formatNumber(count)} colleges`
}

/**
 * Countries with a published page: the admin's featured countries in their order, else the live
 * countries in the staff's order. A country without a page is left out, as there is nowhere to
 * link it. Without GET /countries nothing is listed, featured or not: we cannot check the page.
 */
function abroadDestinations(countries: CountryItem[] | null, featured: { slug: string }[]): Destination[] {
  if (!countries) return []
  const withPage = countries.filter((c) => c.status === 'LIVE' && c.hasPage)
  const bySlug = new Map(withPage.map((c) => [c.slug, c]))
  const picked = featured.flatMap((f) => bySlug.get(f.slug) ?? [])
  return (picked.length ? picked : withPage).slice(0, DESTINATIONS_SHOWN).map((c) => ({
    href: countryHref(c.slug),
    code: c.isoCode,
    name: c.name,
    meta: [collegeCount(c.liveCollegeCount)].filter((m): m is string => !!m),
    nmcAlert: c.nmcAlert,
  }))
}

/** States with a published counselling page, in the staff's order. */
function indiaDestinations(states: StateItem[] | null): Destination[] {
  return (states ?? [])
    .filter((s) => s.hasPage)
    .slice(0, DESTINATIONS_SHOWN)
    .map((s) => ({
      href: stateHref(s.slug),
      code: s.code,
      name: s.name,
      meta: [s.counsellingBody?.name, collegeCount(s.liveCollegeCount)].filter((m): m is string => !!m),
      nmcAlert: false,
    }))
}

/**
 * Everything on the home page comes from the API; a section with no data is left out.
 * - Published NEET years for the hero form and its stamp.
 * - The newest three notices, and the published total for the numbers strip.
 * - College cards: the admin's featured colleges (Indian only, as only Indian college pages are
 *   public), else the first ready Indian colleges. The first one is also the hero record and the
 *   stamp example.
 * - The first published guides, in the staff's order.
 * - Destinations: country and state pages (see abroadDestinations / indiaDestinations).
 * - Site-wide questions (GET /faqs?scope=GLOBAL).
 * No call can break the page: a failure only hides its section.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const api = apiFor(request)
  const featuredConfig = context.get(siteConfigContext)?.data?.featured
  const featured = (featuredConfig?.colleges ?? []).filter((c) => c.kind === 'INDIA')
  const [sources, news, ready, guideList, countryList, stateList, faqList] = await Promise.all([
    safeCall(api.GET('/neet/data-sources')),
    latestNews(api),
    safeCall(api.GET('/colleges/', { params: { query: { kind: 'INDIA', pageSize: COLLEGES_SHOWN } } })),
    safeCall(api.GET('/guides')),
    safeCall(api.GET('/countries')),
    safeCall(api.GET('/counselling/states')),
    safeCall(api.GET('/faqs', { params: { query: { scope: 'GLOBAL' } } })),
  ])
  const guides: GuideCard[] = 'data' in guideList && guideList.data ? guideList.data.items.slice(0, GUIDES_SHOWN) : []
  const abroad = abroadDestinations(
    'data' in countryList && countryList.data ? countryList.data.items : null,
    featuredConfig?.countries ?? [],
  )
  const india = indiaDestinations('data' in stateList && stateList.data ? stateList.data.items : null)
  const faqs = 'data' in faqList && faqList.data ? faqList.data.items : []
  const years = 'data' in sources && sources.data ? sources.data.years.map((y) => String(num(y.year))) : []
  const readyList = 'data' in ready && ready.data ? ready.data : null
  const colleges: CollegeCard[] = (featured.length ? featured : (readyList?.items ?? [])).slice(0, COLLEGES_SHOWN)
  const stamps = colleges[0] ? await stampFacts(api, colleges[0].slug) : null
  return {
    years,
    notices: news.items,
    noticeTotal: news.total,
    collegeTotal: readyList ? Number(readyList.total) : 0,
    colleges,
    stamps,
    guides,
    abroad,
    india,
    faqs,
  }
}

const rot = (deg: string) => ({ '--rot': deg }) as CSSProperties

export default function Home({ loaderData }: Route.ComponentProps) {
  const { years, notices, noticeTotal, collegeTotal, colleges, stamps, guides, abroad, india, faqs } = loaderData

  // Sections below the hero, only those with data. Backgrounds alternate over the ones shown,
  // so a hidden section never leaves two bands of the same colour side by side.
  const sections: { key: string; render: (band: boolean) => ReactNode }[] = [
    { key: 'how', render: (band) => <HowItWorks band={band} /> },
    ...(colleges.length ? [{ key: 'colleges', render: (band: boolean) => <FeaturedColleges band={band} colleges={colleges} /> }] : []),
    ...(stamps ? [{ key: 'stamps', render: (band: boolean) => <StampExplainer band={band} facts={stamps} /> }] : []),
    ...(abroad.length || india.length
      ? [{ key: 'dest', render: (band: boolean) => <Destinations band={band} abroad={abroad} india={india} /> }]
      : []),
    ...(guides.length ? [{ key: 'guides', render: (band: boolean) => <Guides band={band} guides={guides} /> }] : []),
    ...(faqs.length ? [{ key: 'faq', render: (band: boolean) => <SiteFaqs band={band} faqs={faqs} /> }] : []),
    ...(notices.length ? [{ key: 'notices', render: (band: boolean) => <LatestNotices band={band} notices={notices} /> }] : []),
  ]

  return (
    <>
      <Hero
        years={years}
        highlight={colleges[0] ?? null}
        stats={<StatsStrip years={years.length} colleges={collegeTotal} notices={noticeTotal} />}
      />
      <hr className="perf" />
      {sections.map((s, i) => (
        <Fragment key={s.key}>{s.render(i % 2 === 0)}</Fragment>
      ))}
      <TalkToCounsellor source={HOME_SOURCE} />
    </>
  )
}

const sectionClass = (band: boolean) => (band ? 'section band-2' : 'section')

/** "2024 – 2026" from the published years, or one year alone. */
function yearSpan(years: string[]) {
  const sorted = years.map(Number).sort((a, b) => a - b)
  const [first, last] = [sorted[0], sorted.at(-1)]
  return first === last ? String(first) : `${first} – ${last}`
}

function Hero({ years, highlight, stats }: { years: string[]; highlight: CollegeCard | null; stats: ReactNode }) {
  // Admin-set wording from /site/config; null means keep the built-in text.
  const { hero } = useSiteConfig()
  const [scoreError, setScoreError] = useState(false)

  // Check the score before handing off to the rank predictor; without JS the browser submits as is.
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const input = e.currentTarget.elements.namedItem('score') as HTMLInputElement
    const ok = isValidScore(input.value)
    setScoreError(!ok)
    if (!ok) {
      e.preventDefault()
      input.focus()
    }
  }

  return (
    <section className="hero">
      <div className="wrap hero-grid">
        <div>
          <h1>{hero.headline ?? HERO_DEFAULT.headline}</h1>
          <p className="lead">{hero.subtext ?? HERO_DEFAULT.subtext}</p>
          {highlight?.dataCheckedAt && (
            <div className="hero-proof">
              <div className="mini-record">
                <p className="mini-name">
                  <MenuLink item={collegeLink(highlight)} />
                </p>
                <p className="small muted" style={{ margin: '4px 0 12px' }}>
                  {collegePlace(highlight)}
                </p>
                <CollegeMarks c={highlight} />
                <span className="stamp navy" aria-hidden="true">
                  Checked<span className="d">{formatDate(highlight.dataCheckedAt)}</span>
                </span>
              </div>
            </div>
          )}
        </div>
        <div className="hero-form">
          <form
            className="visa security"
            id="rank-form"
            method="get"
            action={PATH}
            noValidate
            onSubmit={onSubmit}
          >
            <div className="visa-head">
              <h2>Check your likely rank</h2>
            </div>
            <div className={scoreError ? 'field err' : 'field'} id="f-score">
              <label htmlFor="score">Your NEET score (out of 720)</label>
              <input
                className="input big"
                id="score"
                name="score"
                inputMode="numeric"
                placeholder="e.g. 585"
                autoComplete="off"
                aria-describedby="score-err"
                aria-invalid={scoreError || undefined}
                onChange={() => scoreError && setScoreError(false)}
              />
              <p className="err-msg" id="score-err" hidden={!scoreError}>
                <Icon name="alert" size={18} />
                <span>Enter a whole number from -180 to 720.</span>
              </p>
            </div>
            <div className={years.length ? 'row-2 hero-row' : undefined}>
              <div className="field">
                <label htmlFor="cat">Category</label>
                <select className="select" id="cat" name="category" defaultValue="OBC">
                  <option value="GENERAL">General</option>
                  <option value="EWS">EWS</option>
                  <option value="OBC">OBC</option>
                  <option value="SC">SC</option>
                  <option value="ST">ST</option>
                </select>
              </div>
              {/* No published year yet: leave the choice out and let the predictor use its default. */}
              {years.length > 0 && (
                <div className="field">
                  <label htmlFor="year">Compare with</label>
                  <select className="select" id="year" name="year" defaultValue={years[0]}>
                    {years.map((y) => (
                      <option key={y} value={y}>
                        NEET {y}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <label className="check" style={{ marginBottom: 16 }}>
              <input type="checkbox" id="pwd" name="pwd" value="1" />
              <span>I have a PwD certificate</span>
            </label>
            <button className="btn btn-primary btn-block" type="submit">
              Show my likely rank <Icon name="arrow" />
            </button>
          </form>
          {years.length > 0 && (
            <span className="stamp" aria-hidden="true">
              Official NTA data<span className="d">{yearSpan(years)}</span>
            </span>
          )}
        </div>
      </div>
      {stats}
    </section>
  )
}

/**
 * A few real counts under the hero. Each shows only past its threshold, and the strip only with
 * at least MIN_STATS of them, so it never reads as a small or padded number.
 */
function StatsStrip({ years, colleges, notices }: { years: number; colleges: number; notices: number }) {
  const stats = [
    colleges >= MIN_COLLEGES_SHOWN && { n: colleges, label: 'medical colleges in India with checked fees' },
    notices >= MIN_NOTICES_SHOWN && { n: notices, label: 'official counselling notices checked' },
    years > 0 && { n: years, label: years === 1 ? 'year of official NTA results' : 'years of official NTA results' },
  ].filter((s): s is { n: number; label: string } => !!s)
  if (stats.length < MIN_STATS) return null
  return (
    <div className="wrap">
      <dl className="home-stats">
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{formatNumber(s.n)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

const STEPS = [
  { icon: 'doc', title: 'Your score', text: 'Enter your NEET marks out of 720 and your category.' },
  {
    icon: 'chart',
    title: 'Your likely rank',
    text: 'We show your All-India rank range from official NTA results. Same score, same answer, every time.',
  },
  {
    icon: 'college',
    title: 'Colleges you can get',
    text: 'See which colleges in India fit that rank, with full fees and past closing ranks.',
  },
] as const

function HowItWorks({ band }: { band: boolean }) {
  return (
    <section className={sectionClass(band)}>
      <div className="wrap">
        <div className="section-head">
          <h2>How it works</h2>
          <p>Three steps, no sign-up. A counsellor can help at any point.</p>
        </div>
        <ol className="route three">
          {STEPS.map((s) => (
            <li key={s.title}>
              <span className="dot">
                <Icon name={s.icon} />
              </span>
              <div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="how-next">
          <a className="btn btn-secondary" href="#rank-form">
            Check your likely rank <Icon name="arrow" />
          </a>
          <p>
            <Icon name="chat" size={18} /> Prefer to talk? <a href="#talk">A counsellor will go through it with you.</a>
          </p>
        </div>
      </div>
    </section>
  )
}

function FeaturedColleges({ band, colleges }: { band: boolean; colleges: CollegeCard[] }) {
  return (
    <section className={sectionClass(band)}>
      <div className="wrap">
        <div className="section-head">
          <h2>Colleges we have checked</h2>
          <p>Every fee, seat count and recognition comes from an official source, with the date we checked it.</p>
        </div>
        <ul className="records home-records">
          {colleges.map((c) => (
            <CollegeRecord key={c.slug} c={c} />
          ))}
        </ul>
      </div>
    </section>
  )
}

/** Real stamps from one college, each with the date it was checked. A stamp without a real date is left out. */
function StampExplainer({ band, facts }: { band: boolean; facts: StampFacts }) {
  const { college, recognisedOn, fees, nmc } = facts
  return (
    <section className={sectionClass(band)}>
      <div className="wrap">
        <div className="section-head">
          <h2>Every fact carries its stamp</h2>
          <p>
            This is how <MenuLink item={collegeLink(college)} /> looks on our site. Every fact shows where it came from and
            when we checked it.
          </p>
        </div>
        <div className="stamp-explain">
          {recognisedOn && (
            <div>
              <span className="stamp green">
                Recognised by NMC<span className="d">{checkedOn(recognisedOn)}</span>
              </span>
              <h3>NMC recognition</h3>
              <p>
                We check every Indian college against the National Medical Commission's list of recognised colleges, and
                show the date we last looked.
              </p>
            </div>
          )}
          {fees && (
            <div>
              <span className="stamp" style={rot('2deg')}>
                Fees: {formatInrShort(fees.totalInr)}
                <span className="d">{checkedOn(fees.checkedOn)}</span>
              </span>
              <h3>Full fees for the whole course</h3>
              <p>
                Tuition, hostel and other college fees for every year, from the college's own fee notice, added up for you.
              </p>
            </div>
          )}
          {nmc && (
            <div>
              {nmc.alert ? (
                <span className="stamp red" style={rot('-2deg')}>
                  NMC alert{nmc.noticeOn && <span className="d">see notice of {formatDate(nmc.noticeOn)}</span>}
                </span>
              ) : (
                <span className="stamp navy" style={rot('-2deg')}>
                  No NMC alert found<span className="d">{checkedOn(nmc.checkedOn)}</span>
                </span>
              )}
              <h3>Warnings, shown plainly</h3>
              <p>
                When NMC issues an alert about a college, we show it in red on that college and link to the notice. We never
                hide it.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function DestList({ items }: { items: Destination[] }) {
  return (
    <ul className="dest-list">
      {items.map((d) => (
        <li key={d.href}>
          <Link to={d.href} prefetch="intent">
            <span className="code">{d.code}</span>
            <span>
              <span className="name">{d.name}</span>
              {d.nmcAlert && (
                <>
                  {' '}
                  <span className="mark red">
                    <Icon name="alert" size={12} /> NMC alert
                  </span>
                </>
              )}
              {d.meta.length > 0 && <span className="meta">{d.meta.join(' · ')}</span>}
            </span>
            <span className="go">
              <Icon name="arrow" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** "MBBS abroad" and "MBBS in India": only pages that exist. A column with none is left out. */
function Destinations({ band, abroad, india }: { band: boolean; abroad: Destination[]; india: Destination[] }) {
  return (
    <section className={sectionClass(band)}>
      <div className="wrap dest">
        {abroad.length > 0 && (
          <div>
            <h2>MBBS abroad</h2>
            <p className="muted" style={{ marginTop: 10 }}>
              Country guides with fees, NMC rules and the colleges we have checked.
            </p>
            <DestList items={abroad} />
          </div>
        )}
        {india.length > 0 && (
          <div>
            <h2>MBBS in India</h2>
            <p className="muted" style={{ marginTop: 10 }}>
              State counselling, seats, fees and past closing ranks for government and private colleges.
            </p>
            <DestList items={india} />
          </div>
        )}
      </div>
    </section>
  )
}

/** Site-wide questions from GET /faqs?scope=GLOBAL. Only rendered when there is at least one. */
function SiteFaqs({ band, faqs }: { band: boolean; faqs: { question: string; answer: string }[] }) {
  return (
    <section className={sectionClass(band)}>
      <div className="wrap">
        <FaqList id="faq" title="Questions parents and students ask" faqs={faqs} />
      </div>
    </section>
  )
}

/** The first published guides from GET /guides. Only rendered when there is at least one. */
function Guides({ band, guides }: { band: boolean; guides: GuideCard[] }) {
  return (
    <section className={sectionClass(band)}>
      <div className="wrap">
        <div className="section-head">
          <h2>NEET guides in plain words</h2>
          <p>Written by our counsellors, checked against the official notice, with the date of the last check.</p>
        </div>
        <GuideList guides={guides} />
        <p style={{ marginTop: 20 }}>
          <Link className="link-arrow" to={GUIDES_PATH}>
            All guides <Icon name="arrow" size={16} />
          </Link>
        </p>
      </div>
    </section>
  )
}

/** The newest notices from GET /news/?pageSize=3. Only rendered when there is at least one. */
function LatestNotices({ band, notices }: { band: boolean; notices: NewsCard[] }) {
  return (
    <section className={sectionClass(band)}>
      <div className="wrap">
        <div className="section-head">
          <h2>Latest notices</h2>
          <p>Counselling notices from the official sites, checked by our team, with a link to each original.</p>
        </div>
        <ul className="guides">
          {notices.map((n) => (
            <li key={n.slug}>
              <Link to={`/news/${n.slug}`} prefetch="intent">
                <b style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  {n.title}
                  <span>
                    {n.source.name} · {placeName(n)} · {publicDateLine(n)}
                  </span>
                </b>
                <Icon name="arrow" />
              </Link>
            </li>
          ))}
        </ul>
        <p style={{ marginTop: 20 }}>
          <Link className="link-arrow" to="/news">
            All notices <Icon name="arrow" size={16} />
          </Link>
        </p>
      </div>
    </section>
  )
}
