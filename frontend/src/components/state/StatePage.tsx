import type { StatePageData } from '../../data/places.server'
import { collegeLink, isLive, type NavItem } from '../../data/navigation'
import { Icon } from '../Icon'
import { MenuLink } from '../site/MenuLink'
import { TalkToCounsellor } from '../site/TalkToCounsellor'
import { useRootData } from '../site/config'
import { Crumbs } from '../shared/Crumbs'
import { Estimate } from '../shared/Estimate'
import { FaqList } from '../shared/FaqList'
import { HOME } from '../shared/home'
import { Markdown } from '../shared/Markdown'
import { SourcesList } from '../shared/SourcesList'
import { formatDate, formatInrShort, formatNumber, NOT_RECORDED, hasText } from '../shared/format'

/*
  The state counselling page, entirely from GET /counselling/states/{slug} and the college list.
  Blocks the API has nothing for are left out; no sample or fallback text stands in for a fact.
*/

type Props = { page: StatePageData }

const link = (label: string, href: string): NavItem => ({ label, href, published: isLive(href) })

const OWNERSHIP = { GOVERNMENT: 'Government', PRIVATE: 'Private', DEEMED: 'Deemed', TRUST: 'Trust' } as const

/** Shown on a step until the official notice gives its date (and staff gave no note). Never a guessed date. */
export const DATE_NOT_ANNOUNCED = 'Date not announced yet'

/** "2025 and 2024", "2025, 2024 and 2023". */
function yearList(years: (string | number)[]): string {
  const ys = years.map(String)
  return ys.length < 2 ? ys.join('') : `${ys.slice(0, -1).join(', ')} and ${ys[ys.length - 1]}`
}

export function StatePage({ page }: Props) {
  const { state, counselling } = page
  const { navigation } = useRootData()
  const finder = navigation.tools.find((t) => t.icon === 'college')?.item
  const body = counselling.counsellingBody
  const hasRanks = page.closingRankYears.length > 0
  const byline = [
    counselling.updatedAt ? `Updated ${formatDate(counselling.updatedAt)}` : null,
    counselling.lastCheckedAt ? `Checked against official notices on ${formatDate(counselling.lastCheckedAt)}` : null,
  ].filter(Boolean)
  const hasFacts = Boolean(body) || hasText(counselling.seatsRule) || hasText(counselling.whoCanApply)

  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME, link('MBBS in India', '/neet-counselling')]} current={state.name} />
        <header className="page-head">
          <h1>NEET UG counselling in {state.name}</h1>
          <p className="lead">
            How state quota seats are filled in {state.name}, which colleges take part
            {hasRanks ? ', their fees and the ranks that got a seat in past years.' : ' and their fees.'}
          </p>
          {byline.length > 0 && (
            <p className="small muted" style={{ margin: 0 }}>
              {byline.join(' · ')}
            </p>
          )}
        </header>
      </div>

      {hasFacts && (
        <section className="wrap" style={{ paddingBottom: 36 }}>
          <div className="facts-band">
            {body && (
              <div>
                <h2>Who runs it</h2>
                <p>
                  {body.name}
                  {body.website && (
                    <>
                      {' '}
                      <a href={body.website} rel="noopener noreferrer" target="_blank">
                        Official site <Icon name="ext" size={14} />
                      </a>
                    </>
                  )}
                </p>
              </div>
            )}
            {hasText(counselling.seatsRule) && (
              <div>
                <h2>Which seats</h2>
                <Markdown text={counselling.seatsRule} />
              </div>
            )}
            {hasText(counselling.whoCanApply) && (
              <div>
                <h2>Who can apply</h2>
                <Markdown text={counselling.whoCanApply} />
              </div>
            )}
          </div>
        </section>
      )}

      {finder && (
        <section className="band-cover" style={{ padding: '28px 0' }}>
          <div className="wrap tool-band">
            <div>
              <h2 style={{ fontSize: '1.375rem', color: '#fff' }}>See which {state.code} colleges fit your rank</h2>
              <p style={{ margin: '6px 0 0', color: 'var(--cover-muted)' }}>
                Compares your likely rank with past closing ranks for your category.
              </p>
            </div>
            <MenuLink className="btn btn-primary" item={finder}>
              Check my colleges in {state.code} <Icon name="arrow" />
            </MenuLink>
          </div>
        </section>
      )}

      <div className="wrap prose" style={{ padding: '40px var(--gut) 64px' }}>
        <CollegeTable page={page} />
        <Steps page={page} />
        <FaqList title={`Questions about ${state.name} counselling`} faqs={page.faqs} />
        <SourcesList sources={page.sources} layout="columns" />
        <p className="small muted" style={{ marginTop: 24 }}>
          {page.meta.disclaimer.text}
        </p>
      </div>
      <TalkToCounsellor source="STATE_PAGE" context={{ homeStateSlug: state.slug }} />
    </>
  )
}

function Steps({ page }: Props) {
  const { steps, counselling } = page
  if (!steps.length) return null
  const sorted = [...steps].sort((a, b) => Number(a.sort) - Number(b.sort))
  return (
    <>
      <h2>How {page.state.name} counselling works</h2>
      <ol className="timeline">
        {sorted.map((s, i) => (
          <li key={`${i}-${s.title}`}>
            {/* Only a date from the official notice; otherwise staff's note or "not announced". */}
            <span className="when">{s.date ? formatDate(s.date) : s.dateNote?.trim() || DATE_NOT_ANNOUNCED}</span>
            <h3 style={{ margin: '2px 0 4px' }}>{s.title}</h3>
            <Markdown text={s.description} />
          </li>
        ))}
      </ol>
      <p className="small muted">
        Dates are filled in from the official notice once it's published.
        {counselling.lastCheckedAt && ` Steps checked ${formatDate(counselling.lastCheckedAt)}.`}
      </p>
    </>
  )
}

function CollegeTable({ page }: Props) {
  const { state, colleges, collegesTotal } = page
  const years = page.closingRankYears
  const allColleges: NavItem = {
    label: `See all colleges in ${state.name}`,
    href: `/colleges?state=${state.slug}`,
    // The list ignores a state that has no colleges and would show every college.
    published: isLive('/colleges') && colleges.length > 0,
  }

  return (
    <>
      <h2 style={{ marginTop: 0 }}>Medical colleges in {state.name} counselling</h2>
      {colleges.length ? (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>College</th>
                <th>Type</th>
                <th className="r">Seats</th>
                <th className="r">Fees, whole course</th>
              </tr>
            </thead>
            <tbody>
              {colleges.map((c) => (
                <tr key={c.slug}>
                  <td>
                    <MenuLink item={collegeLink(c)} />
                  </td>
                  <td>{c.ownership ? OWNERSHIP[c.ownership] : NOT_RECORDED}</td>
                  <td className="r">{c.mbbsSeats != null ? formatNumber(Number(c.mbbsSeats)) : NOT_RECORDED}</td>
                  <td className="r">{c.totalCourseFeeInr != null ? formatInrShort(Number(c.totalCourseFeeInr)) : NOT_RECORDED}</td>
                </tr>
              ))}
            </tbody>
            {collegesTotal > colleges.length && (
              <caption>
                {colleges.length} of {collegesTotal} colleges shown.
              </caption>
            )}
          </table>
        </div>
      ) : (
        <p>No colleges in {state.name} are on our list yet.</p>
      )}
      {years.length > 0 && <p style={{ marginTop: 12 }}>Closing ranks for {yearList(years)} are on each college's page.</p>}
      {allColleges.published && (
        <p style={{ marginTop: 12 }}>
          <MenuLink className="btn btn-secondary" item={allColleges} />
        </p>
      )}
      <Estimate lead="Closing ranks change every year." />
    </>
  )
}
