import type { CountryPageData } from '../../data/places.server'
import { abroadListHref, isLive, type NavItem } from '../../data/navigation'
import { CollegeRecord } from '../college/CollegeRecord'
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
import { courseLength, currencyName, formatDate, formatLakhRange, formatRate, MONTHS, hasText } from '../shared/format'

/*
  The country page, entirely from GET /countries/{slug} and the college list. Every block is left
  out when the API has nothing for it: no sample or fallback text ever stands in for a fact.
*/

type Props = { page: CountryPageData }

const link = (label: string, href: string): NavItem => ({ label, href, published: isLive(href) })

/** How many college records the page shows before "See all". */
const SHOWN = 3

const RED = { color: 'var(--red)' }

/** "Checked 14 Oct 2026", only when the date is known. */
const Checked = ({ at }: { at: string | null }) => (at ? <p className="small muted">Checked {formatDate(at)}</p> : null)

const hasValid = (p: CountryPageData) => hasText(p.content.recognitionExplainer) || p.content.recognitionRules.length > 0
const hasCost = (p: CountryPageData) => p.content.costRows.length > 0 || hasText(p.content.costNote) || p.fx !== null
const hasWeigh = (p: CountryPageData) => p.content.whyStudy.length > 0 || p.content.cautions.length > 0
const hasAlert = (p: CountryPageData) => p.nmcAlert || p.nmcNotices.length > 0

export function CountryPage({ page }: Props) {
  const { country, content } = page
  const byline = [
    content.writtenBy ? `Written by ${content.writtenBy}` : null,
    content.reviewedBy ? `Reviewed by ${content.reviewedBy}` : null,
    content.updatedAt ? `Updated ${formatDate(content.updatedAt)}` : null,
  ].filter(Boolean)

  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME, link('MBBS abroad', '/mbbs-abroad')]} current={country.name} />
        <header className={content.heroImageUrl ? 'page-head head-grid' : 'page-head'}>
          <div>
            <h1>MBBS in {country.name}</h1>
            <Markdown text={content.intro} className="lead" />
            {byline.length > 0 && (
              <p className="small muted" style={{ margin: 0 }}>
                {byline.join(' · ')}
              </p>
            )}
          </div>
          {content.heroImageUrl && (
            <img
              src={content.heroImageUrl}
              alt={content.heroImageHint ?? ''}
              style={{ width: '100%', aspectRatio: '16/10', objectFit: 'cover', borderRadius: 'var(--r-lg)' }}
            />
          )}
        </header>
      </div>
      <Glance page={page} />
      <hr className="perf" />

      <div className="wrap split side" style={{ padding: '40px var(--gut) 64px' }}>
        <article className="prose">
          {hasAlert(page) && <NmcAlert page={page} />}
          {hasValid(page) && <Valid page={page} first={!hasAlert(page)} />}
          <Colleges page={page} />
          {hasCost(page) && <Cost page={page} />}

          {content.admissionSteps.length > 0 && (
            <>
              <h2 id="eligible">Who can apply</h2>
              <ul>
                {content.admissionSteps.map((s, i) => (
                  <li key={`${i}-${s}`}>{s}</li>
                ))}
              </ul>
              <Checked at={content.lastCheckedAt} />
            </>
          )}

          {hasWeigh(page) && (
            <>
              <h2 id="weigh">Things to weigh up honestly</h2>
              <div className="weigh">
                <Lines title="Why students choose it" lines={content.whyStudy} />
                <Lines title="What to be careful about" lines={content.cautions} />
              </div>
            </>
          )}

          <FaqList id="faq" title={`Questions about MBBS in ${country.name}`} faqs={page.faqs} />
          <SourcesList sources={page.sources} />
          <p className="small muted" style={{ marginTop: 24 }}>
            {page.meta.disclaimer.text}
          </p>
        </article>
        <OnThisPage page={page} />
      </div>
      <TalkToCounsellor source="COUNTRY_PAGE" context={{ countrySlugs: [country.slug] }} />
    </>
  )
}

function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (!lines.length) return null
  return (
    <div>
      <h3>{title}</h3>
      <ul>
        {lines.map((s, i) => (
          <li key={`${i}-${s}`}>{s}</li>
        ))}
      </ul>
    </div>
  )
}

/** Facts at a glance: only the ones the page has. */
function Glance({ page }: Props) {
  const { country, content, colleges } = page
  const collegeAlerts = colleges.filter((c) => c.badges.nmcAlert !== 'NONE').length
  let alerts: string | null = 'None found'
  if (page.nmcNotices.length || page.nmcAlert) alerts = 'Country alert'
  else if (collegeAlerts) alerts = `On ${collegeAlerts} ${collegeAlerts === 1 ? 'college' : 'colleges'}`

  const fee = content.typicalFeeRange
  const rows: [string, string | null, boolean?][] = [
    ['Course length', content.courseLengthMonths != null ? courseLength(content.courseLengthMonths) : null],
    ['Taught in', content.teachingLanguage],
    ['Total fees (range)', fee ? formatLakhRange(Number(fee.minInr), Number(fee.maxInr)) : null],
    ['Intake', content.intakeMonths.length ? content.intakeMonths.map((m) => MONTHS[Number(m) - 1]).filter(Boolean).join(', ') : null],
    ['Colleges on our list', page.collegesTotal > 0 ? `${page.collegesTotal} checked` : null],
    ['NMC alerts', alerts, alerts !== 'None found'],
    ['Flight from Delhi', country.typicalFlightFromDelhi],
    ['Winter low', content.winterLow],
  ]
  const shown = rows.filter(([, value]) => value)

  return (
    <section className="wrap" style={{ paddingBottom: 28 }}>
      <dl className="glance">
        {shown.map(([label, value, red]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd style={red ? RED : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
      {content.lastCheckedAt && (
        <p className="small muted" style={{ margin: '10px 0 0' }}>
          Country facts checked {formatDate(content.lastCheckedAt)}. Each college on the list shows its own check date.
        </p>
      )}
      {fee && (
        <div style={{ marginTop: 16 }}>
          <Estimate lead="Fees are estimates." />
        </div>
      )}
    </section>
  )
}

/** NMC's country-level notices, in red. A foreign college is never "approved", only alerted on. */
function NmcAlert({ page }: Props) {
  return (
    <div className="callout" style={{ borderColor: 'var(--red)', marginTop: 0 }} id="nmc-alert">
      <h3 style={RED}>
        <Icon name="alert" size={16} /> NMC alert
      </h3>
      {page.nmcNotices.length ? (
        page.nmcNotices.map((n) => (
          <p key={`${n.url}-${n.publishedAt}`}>
            <a href={n.url} rel="noopener noreferrer" target="_blank">
              {n.title} <Icon name="ext" size={14} />
            </a>{' '}
            <span className="muted">
              {n.severity === 'WARNING' ? 'Warning' : 'Advisory'}, notice of {formatDate(n.publishedAt)}, checked {formatDate(n.checkedAt)}.
            </span>
          </p>
        ))
      ) : (
        <p>NMC has issued an alert about colleges in {page.country.name}. Each college on our list shows its own alert.</p>
      )}
    </div>
  )
}

function Valid({ page, first }: Props & { first: boolean }) {
  const { country, content } = page
  return (
    <>
      <h2 id="valid" style={first ? { marginTop: 0 } : undefined}>
        Is an MBBS from {country.name} valid in India?
      </h2>
      <Markdown text={content.recognitionExplainer} />
      {content.recognitionRules.length > 0 && (
        <ul className="rule-list">
          {content.recognitionRules.map((r, i) => (
            <li key={`${i}-${r.strong}`}>
              <Icon name="check" />
              <span>
                <strong>{r.strong}</strong>
                {/^[,.;:)]/.test(r.rest) ? r.rest : ` ${r.rest}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Estimate disclaimer="FOREIGN_COLLEGES_NMC" />
      <Checked at={content.lastCheckedAt} />
    </>
  )
}

function Colleges({ page }: Props) {
  const { country, colleges } = page
  const allColleges: NavItem = {
    label: `See all ${page.collegesTotal} colleges in ${country.name}`,
    href: abroadListHref(country.slug),
    published: isLive('/colleges') && page.collegesTotal > SHOWN,
  }
  const allListed = colleges.length > 0 && colleges.every((c) => c.badges.wdomsListed === 'LISTED')
  return (
    <>
      <h2 id="colleges">Colleges in {country.name} we have checked</h2>
      {colleges.length ? (
        <>
          <p>
            {allListed
              ? 'Each college is listed in the World Directory of Medical Schools.'
              : 'Each college shows its World Directory of Medical Schools status.'}{' '}
            Fees are for the whole course, in rupees, at the exchange rate on the date shown on the college page.
          </p>
          <ul className="records" style={{ marginTop: 16 }}>
            {colleges.slice(0, SHOWN).map((c) => (
              <CollegeRecord key={c.slug} c={c} />
            ))}
          </ul>
        </>
      ) : (
        <p>No colleges in {country.name} are on our list yet.</p>
      )}
      {allColleges.published && (
        <p style={{ marginTop: 16 }}>
          <MenuLink className="btn btn-secondary" item={allColleges} />
        </p>
      )}
    </>
  )
}

function Cost({ page }: Props) {
  const { content, fx } = page
  return (
    <>
      <h2 id="cost">What it really costs</h2>
      {content.costRows.length > 0 && (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Cost</th>
                <th className="r">Per year</th>
                <th className="r">Whole course</th>
              </tr>
            </thead>
            <tbody>
              {content.costRows.map((r, i) => (
                <tr key={`${i}-${r.label}`}>
                  <td>{r.label}</td>
                  <td className="r">{formatLakhRange(Number(r.perYearInr.min), Number(r.perYearInr.max))}</td>
                  <td className="r">{formatLakhRange(Number(r.wholeCourseInr.min), Number(r.wholeCourseInr.max))}</td>
                </tr>
              ))}
            </tbody>
            {content.lastCheckedAt && <caption>Checked {formatDate(content.lastCheckedAt)}.</caption>}
          </table>
        </div>
      )}
      <Markdown text={content.costNote} className="small" />
      {fx && (
        <p className="small muted">
          Exchange rate {formatRate(fx.rateToInr)} per {currencyName(fx.currency)} on {formatDate(fx.asOf)}.
        </p>
      )}
      <Estimate lead="Fees are estimates." style={{ marginTop: 14 }} />
    </>
  )
}

function OnThisPage({ page }: Props) {
  const { navigation } = useRootData()
  const finder = navigation.tools.find((t) => t.icon === 'college')?.item
  const items: [string, string, boolean][] = [
    ['nmc-alert', 'NMC alert', hasAlert(page)],
    ['valid', 'Is it valid in India?', hasValid(page)],
    ['colleges', "Colleges we've checked", true],
    ['cost', 'What it really costs', hasCost(page)],
    ['eligible', 'Who can apply', page.content.admissionSteps.length > 0],
    ['weigh', 'Things to weigh up', hasWeigh(page)],
    ['faq', 'Questions', page.faqs.length > 0],
    ['sources', 'Sources and dates', page.sources.length > 0],
  ]
  return (
    <aside className="toc-side">
      <div className="visa security">
        <h2 style={{ fontSize: '1.125rem' }}>On this page</h2>
        <nav className="toc" style={{ marginTop: 8 }} aria-label="On this page">
          <ol>
            {items
              .filter(([, , shown]) => shown)
              .map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`}>{label}</a>
                </li>
              ))}
          </ol>
        </nav>
        {finder && (
          <>
            <hr className="perf" style={{ margin: '18px 0' }} />
            <p style={{ fontWeight: 650, marginBottom: 10 }}>Which colleges in {page.country.name} fit your rank and budget?</p>
            <MenuLink className="btn btn-primary btn-block" item={finder}>
              Open the College Finder
            </MenuLink>
          </>
        )}
      </div>
    </aside>
  )
}
