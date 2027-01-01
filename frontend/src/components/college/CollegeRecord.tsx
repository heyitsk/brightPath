import type { ReactNode } from 'react'
import type { CollegeCard } from '../../data/colleges'
import { collegeLink } from '../../data/navigation'
import { Icon } from '../Icon'
import { MenuLink } from '../site/MenuLink'
import { collegePlace } from './college-data'
import { courseLength, formatDate, formatInrShort, NO_DATE, NOT_RECORDED } from '../shared/format'

/**
 * The marks on a college card. Indian colleges: NMC recognition. Foreign colleges are never
 * "approved": WDOMS listing and NMC 2021 rules. Both show an NMC alert in red.
 */
export function CollegeMarks({ c }: { c: CollegeCard }) {
  const { nmcRecognised, wdomsListed, meetsNmc2021, nmcAlert } = c.badges
  return (
    <div className="marks">
      {c.kind === 'INDIA' && nmcRecognised === true && (
        <span className="mark green">
          <Icon name="check" size={14} /> Recognised by NMC
        </span>
      )}
      {c.kind === 'INDIA' && nmcRecognised === false && <span className="mark red">Not on the NMC recognised list</span>}
      {wdomsListed === 'LISTED' && (
        <span className="mark green">
          <Icon name="check" size={14} /> Listed in WDOMS
        </span>
      )}
      {wdomsListed === 'NOT_LISTED' && <span className="mark red">Not listed in WDOMS</span>}
      {wdomsListed === 'UNKNOWN' && <span className="mark grey">WDOMS listing unknown</span>}
      {meetsNmc2021 === 'MEETS' && (
        <span className="mark">
          <Icon name="shield" size={14} /> Meets NMC 2021 rules
        </span>
      )}
      {meetsNmc2021 === 'DOES_NOT_MEET' && <span className="mark red">Does not meet NMC 2021 rules</span>}
      {meetsNmc2021 === 'UNKNOWN' && <span className="mark grey">NMC 2021 rules unknown</span>}
      {nmcAlert !== 'NONE' && (
        <span className="mark red">
          <Icon name="alert" size={14} /> NMC alert
        </span>
      )}
    </div>
  )
}

/** One college card in a `.records` list: name, place, marks, then total fees, seats or course length, and the check date. `pick`: the tick box to compare it, where the page has one. */
export function CollegeRecord({ c, pick }: { c: CollegeCard; pick?: ReactNode }) {
  return (
    <li className="record" style={{ gridTemplateColumns: '1fr' }}>
      <div>
        <h3>
          <MenuLink item={collegeLink(c)} />
        </h3>
        <p className="place">{collegePlace(c)}</p>
        <CollegeMarks c={c} />
      </div>
      <dl className="facts" style={{ gridTemplateColumns: 'repeat(3,auto)', justifyContent: 'start', gap: '8px 28px' }}>
        <div>
          <dt>Total fees</dt>
          <dd>{c.totalCourseFeeInr != null ? formatInrShort(Number(c.totalCourseFeeInr)) : NOT_RECORDED}</dd>
        </div>
        {c.kind === 'INDIA' ? (
          <div>
            <dt>MBBS seats</dt>
            <dd>{c.mbbsSeats != null ? Number(c.mbbsSeats) : NOT_RECORDED}</dd>
          </div>
        ) : (
          <div>
            <dt>Course</dt>
            <dd>{courseLength(c.courseLengthMonths)}</dd>
          </div>
        )}
        <div>
          <dt>Checked</dt>
          <dd>{c.dataCheckedAt ? formatDate(c.dataCheckedAt) : NO_DATE}</dd>
        </div>
      </dl>
      {pick}
    </li>
  )
}
