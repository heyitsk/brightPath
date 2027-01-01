import { Fragment, type CSSProperties } from 'react'
import { collegeLink } from '../../data/navigation'
import { COMPARE_LIVE } from '../../features'
import type { AbroadCollegePage } from '../../data/colleges'
import { compareHref } from '../compare/compare'
import { Icon } from '../Icon'
import { MenuLink } from '../site/MenuLink'
import { TalkToCounsellor } from '../site/TalkToCounsellor'
import { useDisclaimer, usePlaceLink } from '../site/config'
import { MissingDisclaimer } from '../site/MissingDisclaimer'
import { Crumbs } from '../shared/Crumbs'
import { HOME } from '../shared/home'
import { Estimate } from '../shared/Estimate'
import { FaqList } from '../shared/FaqList'
import { collegeSources, COLLEGE_SOURCES_NOTE, feeSourceTitle, type Fee } from './college-data'
import { SourcesList } from '../shared/SourcesList'
import {
  checkedOn,
  courseLength,
  currencyName,
  formatDate,
  formatInr,
  formatInrShort,
  formatNumber,
  formatRate,
  MONTHS,
  NO_DATE,
  NOT_RECORDED,
} from '../shared/format'

type Props = { college: AbroadCollegePage }

const ownership = { GOVERNMENT: 'Public', PRIVATE: 'Private', DEEMED: 'Deemed', TRUST: 'Trust' } as const

/** "at 88.50 per US dollar on 1 Oct 2026": how the fee was converted to rupees. */
function conversion(fee: Fee): string {
  const unit = currencyName(fee.currency)
  const when = fee.rateAsOf ? ` on ${formatDate(fee.rateAsOf)}` : ` (rate ${NO_DATE})`
  return `at ${formatRate(Number(fee.rateToInr))} per ${unit}${when}`
}

/** The fee as the college quotes it, e.g. "37,800 USD". */
const quoted = (fee: Fee) => `${formatNumber(Number(fee.total))} ${fee.currency}`

/**
 * The NEET rule. Staff may set it as the "NEET UG" eligibility entry. Without one, it is the NMC
 * rule for every Indian student studying MBBS abroad, not a fact about the college.
 */
const NEET_KEY = 'NEET UG'
const neetRule = (p: AbroadCollegePage['abroad']) => p.eligibility?.[NEET_KEY] ?? 'Qualified'


export function AbroadCollege({ college }: Props) {
  const countryName = college.country?.name
  const country = usePlaceLink().country(college.country?.slug ?? '', countryName ? `MBBS in ${countryName}` : 'MBBS abroad')
  const asideTitle = !countryName || college.nearby.every((r) => r.city === college.city) ? college.city : countryName
  return (
    <>
      <div className="wrap">
        <Crumbs parents={[HOME, country]} current={college.name} />
        <Header college={college} />
      </div>
      <hr className="perf" />
      <div className="wrap split side" style={{ padding: '40px var(--gut) 64px' }}>
        <article className="prose">
          <Gallery college={college} />
          {college.description && <About text={college.description} />}
          <Fees college={college} />
          <Recognition college={college} />
          <Eligibility college={college} />
          <FaqList faqs={college.faqs} />
          <SourcesList sources={collegeSources(college)} footnote={COLLEGE_SOURCES_NOTE} layout="columns" />
        </article>
        <aside>
          <div className="visa security sticky-cta">
            <h2 style={{ fontSize: '1.125rem' }}>Other colleges in {asideTitle}</h2>
            {college.nearby.length ? (
              <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 16px' }}>
                {college.nearby.map((r) => (
                  <li key={r.slug} style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                    <MenuLink item={collegeLink(r)} />
                    {r.totalCourseFeeInr != null && (
                      <>
                        <br />
                        <span className="small muted">{formatInrShort(Number(r.totalCourseFeeInr))} total</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted" style={{ margin: '10px 0 16px' }}>
                No other colleges listed yet.
              </p>
            )}
            {/* Shown once the compare page exists (COMPARE_LIVE in features.ts). */}
            {COMPARE_LIVE && (
              <MenuLink
                className="btn btn-secondary btn-block"
                item={{ label: 'Compare with similar colleges', href: compareHref([college.slug, ...college.nearby.slice(0, 2).map((n) => n.slug)]), published: COMPARE_LIVE }}
              />
            )}
          </div>
        </aside>
      </div>
      <TalkToCounsellor source="COLLEGE_PAGE" context={{ collegeSlugs: [college.slug] }} />
    </>
  )
}

function Header({ college }: Props) {
  const p = college.abroad
  const fee = college.fee
  // The API sends no country code; this decorative line uses the first letters of the country slug.
  const code = (college.country?.slug ?? '').slice(0, 3).toUpperCase()
  const mrz = `COL<${code}<${college.slug.toUpperCase().replaceAll('-', '<')}<<${p.wdoms.id ?? ''}`.padEnd(44, '<')
  const feeDate = fee?.checkedAt ?? null
  // Facts the API has no value for are left out of the line.
  const lead = [
    [college.city, college.country?.name].filter(Boolean).join(', '),
    college.ownership ? `${ownership[college.ownership]} university` : null,
    college.courseLengthMonths != null ? `MBBS, ${courseLength(college.courseLengthMonths)}` : 'MBBS',
  ]
    .filter(Boolean)
    .join(' · ')
  let rateNote = 'Fees not recorded yet'
  if (fee && fee.currency === 'INR') rateNote = 'Tuition, hostel and other fees for the whole course, in rupees'
  else if (fee) rateNote = `Tuition, hostel and other fees for the whole course (${quoted(fee)}), ${conversion(fee)}`

  return (
    <header className="c-head">
      <div>
        <h1>{college.name}</h1>
        <p className="lead" style={{ marginTop: 10 }}>
          {lead}
        </p>
        <Stamps college={college} />
        <p className="small muted">
          Each mark shows the date it was checked. <a href="#sources">See all sources</a>
        </p>
      </div>
      <div className="datapage datacard">
        <p className="k">Total cost, whole course</p>
        <p className="big">{college.totalCourseFeeInr != null ? formatInrShort(Number(college.totalCourseFeeInr)) : NOT_RECORDED}</p>
        <p className="k" style={{ marginBottom: 16 }}>
          {rateNote}
        </p>
        <dl style={{ marginTop: 0 }}>
          <div>
            <dt>Taught in</dt>
            <dd>
              {p.teachingLanguage ?? NOT_RECORDED}
              {p.teachingLanguage && p.languageNote ? `, ${p.languageNote}` : ''}
            </dd>
          </div>
          <div>
            <dt>Intake</dt>
            <dd>{p.intakeMonths.length ? p.intakeMonths.map((m) => MONTHS[Number(m) - 1] ?? String(m)).join(', ') : NOT_RECORDED}</dd>
          </div>
          <div>
            <dt>Seats for Indians</dt>
            <dd>{p.seatsForIndians != null ? Number(p.seatsForIndians) : NOT_RECORDED}</dd>
          </div>
          <div>
            <dt>Min. NEET</dt>
            <dd>{neetRule(p)}</dd>
          </div>
        </dl>
        <p className="k" style={{ marginBottom: 16 }}>
          {college.dataCheckedAt ? `Course facts checked ${formatDate(college.dataCheckedAt)}` : `Course facts ${NO_DATE}`}
          {feeDate ? `, fees checked ${formatDate(feeDate)}` : ''}
        </p>
        <div style={{ display: 'grid', gap: 10 }}>
          <a className="btn btn-primary btn-block" href="#talk">
            Talk to a counsellor about this college
          </a>
          {/* Shown once the compare page exists (COMPARE_LIVE in features.ts). */}
          {COMPARE_LIVE && (
            <MenuLink className="btn btn-light btn-block" item={{ label: 'Add to compare', href: compareHref([college.slug]), published: COMPARE_LIVE }}>
              <Icon name="scale" /> Add to compare
            </MenuLink>
          )}
        </div>
        <div style={{ marginTop: 14 }}>
          <Estimate lead="Fees can change." />
        </div>
        <p className="mrz" aria-hidden="true">
          {mrz}
        </p>
      </div>
    </header>
  )
}

/** The three official marks. Wording follows the rules: never "approved" for a foreign college. */
function Stamps({ college }: Props) {
  const { wdoms, nmc2021 } = college.abroad
  const { nmc } = college
  const wdomsDate = checkedOn(wdoms.checkedAt)
  const nmcRulesDate = checkedOn(nmc2021.checkedAt)
  const alert = nmc.alert !== 'NONE'
  const notice = alert ? nmc.notices[0] : undefined
  const alertDate = checkedOn(nmc.checkedAt)
  const id = wdoms.id ? `ID ${wdoms.id} · ` : ''

  return (
    <div className="stamps">
      {wdoms.status === 'LISTED' && (
        <span className="stamp green">
          Listed in WDOMS
          <span className="d">
            {id}
            {wdomsDate}
          </span>
        </span>
      )}
      {wdoms.status === 'NOT_LISTED' && (
        <span className="stamp red">
          Not listed in WDOMS<span className="d">{wdomsDate}</span>
        </span>
      )}
      {wdoms.status === 'UNKNOWN' && (
        <span className="stamp navy">
          WDOMS listing unknown<span className="d">{wdomsDate}</span>
        </span>
      )}

      {nmc2021.status === 'MEETS' && (
        <span className="stamp">
          Meets NMC 2021 rules<span className="d">{nmcRulesDate}</span>
        </span>
      )}
      {nmc2021.status === 'DOES_NOT_MEET' && (
        <span className="stamp red">
          Does not meet NMC 2021 rules<span className="d">{nmcRulesDate}</span>
        </span>
      )}
      {nmc2021.status === 'UNKNOWN' && (
        <span className="stamp navy">
          NMC 2021 rules unknown<span className="d">{nmcRulesDate}</span>
        </span>
      )}

      {notice && (
        <a className="stamp red" href={notice.url} rel="noopener noreferrer" target="_blank" style={{ textDecoration: 'none' }}>
          NMC alert<span className="d">notice of {formatDate(notice.publishedAt)}</span>
        </a>
      )}
      {alert && !notice && (
        <span className="stamp red">
          NMC alert<span className="d">{alertDate}</span>
        </span>
      )}
      {!alert && (
        <span className="stamp navy">
          No NMC alert found<span className="d">{alertDate}</span>
        </span>
      )}
    </div>
  )
}

/** The college's own photo, when there is one. No placeholder tile on a public page. */
function Gallery({ college }: Props) {
  if (!college.heroImageUrl) return null
  return (
    <div className="gallery">
      <img src={college.heroImageUrl} alt={college.name} style={{ width: '100%', borderRadius: 'var(--r-lg)' }} />
    </div>
  )
}

export function About({ text }: { text: string }) {
  return (
    <>
      <h2>About the college</h2>
      {text.split(/\n\s*\n/).map((para) => (
        <p key={para}>{para}</p>
      ))}
    </>
  )
}

function Fees({ college }: Props) {
  const fee = college.fee
  if (!fee) {
    return (
      <>
        <h2>Fees, whole course</h2>
        <p>Fees not recorded yet.</p>
      </>
    )
  }
  const foreign = fee.currency !== 'INR'
  const source = feeSourceTitle(college) ?? 'college fee notice'

  return (
    <>
      <h2>Fees, whole course</h2>
      <div className="tbl-wrap">
        <table className="fees-tbl">
          <tbody>
            {foreign && (
              <tr>
                <td>As the college quotes it</td>
                <td className="r">{quoted(fee)}</td>
              </tr>
            )}
            <tr>
              <td>
                <b>In rupees</b>
              </td>
              <td className="r">
                <b>{formatInr(Number(fee.totalInr))}</b>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="tbl-note">
        Tuition, hostel and other college fees for every year of the course, added up.{' '}
        {foreign ? `Converted ${conversion(fee)}.` : 'Amounts are in rupees.'} Source: {source}, {checkedOn(fee.checkedAt)}. Food, flights and
        visa are not included.
      </p>
      <Estimate lead="Fees can change." />
    </>
  )
}

function Check({ ok, label }: { ok: boolean | null; label: string }) {
  return (
    <li>
      {label}: {ok === true ? 'yes' : ok === false ? 'no' : 'not checked yet'}
    </li>
  )
}

function Recognition({ college }: Props) {
  const p = college.abroad
  const { wdoms, nmc2021 } = p
  const { nmc } = college
  const foreign = useDisclaimer('FOREIGN_COLLEGES_NMC')
  const alerts = nmc.alert !== 'NONE' ? nmc.notices : []
  const redH3: CSSProperties = { color: 'var(--red)' }
  const rulesNote = `NMC does not approve foreign colleges; it is your course that must meet these rules.`

  return (
    <>
      <h2>Recognition, explained</h2>

      <div className="callout">
        {wdoms.status === 'LISTED' && (
          <>
            <h3>
              <Icon name="check" size={16} /> Listed in the World Directory of Medical Schools
            </h3>
            <p>
              The college has an entry in WDOMS{wdoms.id ? `, ID ${wdoms.id}` : ''}. {checkedOn(wdoms.checkedAt)}.{' '}
              {wdoms.url && (
                <a href={wdoms.url} rel="noopener noreferrer" target="_blank">
                  View the entry <Icon name="ext" size={14} />
                </a>
              )}
            </p>
          </>
        )}
        {wdoms.status === 'NOT_LISTED' && (
          <>
            <h3 style={redH3}>
              <Icon name="alert" size={16} /> Not listed in the World Directory of Medical Schools
            </h3>
            <p>We could not find this college in WDOMS. {checkedOn(wdoms.checkedAt)}.</p>
          </>
        )}
        {wdoms.status === 'UNKNOWN' && (
          <>
            <h3>WDOMS listing not confirmed yet</h3>
            <p>We have not yet confirmed whether this college is in WDOMS. {checkedOn(wdoms.checkedAt)}.</p>
          </>
        )}
      </div>

      <div className="callout">
        {nmc2021.status === 'MEETS' && (
          <>
            <h3>
              <Icon name="shield" size={16} /> Meets NMC's 2021 rules for study abroad
            </h3>
            <p>
              The course runs {courseLength(college.courseLengthMonths)}
              {p.teachingLanguage ? `, is taught in ${p.teachingLanguage}` : ''}
              {p.internshipMonths != null ? `, and includes a ${Number(p.internshipMonths)}-month internship` : ''}.{' '}
              {checkedOn(nmc2021.checkedAt)}. {rulesNote}
            </p>
          </>
        )}
        {nmc2021.status === 'DOES_NOT_MEET' && (
          <>
            <h3 style={redH3}>
              <Icon name="alert" size={16} /> Does not meet NMC's 2021 rules for study abroad
            </h3>
            <p>
              At least one of the three rules is not met. {checkedOn(nmc2021.checkedAt)}. {rulesNote}
            </p>
          </>
        )}
        {nmc2021.status === 'UNKNOWN' && (
          <>
            <h3>NMC 2021 rules: not fully checked yet</h3>
            <p>
              We have not been able to confirm all three rules for this course. {checkedOn(nmc2021.checkedAt)}. {rulesNote}
            </p>
          </>
        )}
        <ul>
          <Check ok={nmc2021.lengthOk} label="Course length of at least 54 months" />
          <Check ok={nmc2021.englishOk} label="Taught in English" />
          <Check ok={nmc2021.internshipOk} label="12-month internship at the same college" />
        </ul>
      </div>

      {alerts.length ? (
        <div className="callout" style={{ borderColor: 'var(--red)' }}>
          <h3 style={redH3}>
            <Icon name="alert" size={16} /> NMC alert
          </h3>
          {alerts.map((n) => (
            <p key={`${n.url}-${n.publishedAt}`}>
              <a href={n.url} rel="noopener noreferrer" target="_blank">
                {n.title} <Icon name="ext" size={14} />
              </a>{' '}
              <span className="muted">
                Notice of {formatDate(n.publishedAt)}, {checkedOn(n.checkedAt)}.
              </span>
            </p>
          ))}
        </div>
      ) : (
        <div className="callout">
          <h3>No NMC alert found</h3>
          <p>
            {nmc.checkedAt ? `We checked NMC's public notices on ${formatDate(nmc.checkedAt)}.` : `NMC notices check ${NO_DATE}.`} If
            NMC issues an alert about this college, it will appear here in red.
          </p>
        </div>
      )}

      {foreign ? (
        <p className="estimate">
          <Icon name="info" />
          <span>{foreign}</span>
        </p>
      ) : (
        <MissingDisclaimer name="FOREIGN_COLLEGES_NMC" />
      )}
    </>
  )
}

function Eligibility({ college }: Props) {
  const p = college.abroad
  // Staff write eligibility as { label: rule } pairs; NEET UG has its own first row.
  const rules = Object.entries(p.eligibility ?? {}).filter(([label]) => label !== NEET_KEY)
  return (
    <>
      <h2>Who can apply</h2>
      <dl className="kv">
        <dt>NEET UG</dt>
        <dd>{neetRule(p)}</dd>
        {rules.length ? (
          rules.map(([label, rule]) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd>{rule}</dd>
            </Fragment>
          ))
        ) : (
          <>
            <dt>Class 12 PCB</dt>
            <dd>{NOT_RECORDED}</dd>
            <dt>Age</dt>
            <dd>{NOT_RECORDED}</dd>
          </>
        )}
        <dt>Documents</dt>
        <dd>{p.documents.length ? p.documents.join(', ') : NOT_RECORDED}</dd>
      </dl>
      <p className="small muted">{college.dataCheckedAt ? `Checked ${formatDate(college.dataCheckedAt)}` : `Checked: ${NO_DATE}`}</p>
    </>
  )
}
