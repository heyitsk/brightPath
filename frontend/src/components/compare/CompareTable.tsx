import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import { collegeLink } from '../../data/navigation'
import { Icon } from '../Icon'
import type { Category } from '../rank/labels'
import { NOT_RECORDED } from '../shared/format'
import { MenuLink } from '../site/MenuLink'
import {
  applies,
  compareHref,
  GROUP_LABEL,
  isBad,
  isEmptyRow,
  placeOf,
  valueText,
  type CompareCollege,
  type CompareResponse,
  type CompareRow,
} from './compare'

/**
 * The side-by-side table (v3 `.cmp` grid). On phones each row's label sits above its values, so
 * nothing scrolls sideways. It is a grid of divs, so the table roles are written out.
 */
export function CompareTable({ data, category }: { data: CompareResponse; category: Category }) {
  const [onlyDifferent, setOnlyDifferent] = useState(false)
  const { colleges } = data
  const recorded = data.rows.filter((r) => !isEmptyRow(r))
  const empty = data.rows.filter(isEmptyRow)
  const rows = onlyDifferent ? recorded.filter((r) => r.differs) : recorded
  const slugs = colleges.map((c) => c.slug)
  return (
    <>
      <div className="cmp-bar">
        <label className="cmp-toggle">
          <input type="checkbox" checked={onlyDifferent} onChange={(e) => setOnlyDifferent(e.target.checked)} />
          Show only what's different
        </label>
        <span className="small muted cmp-key">Rows with a gold edge are different</span>
      </div>
      <div className={`cmp cmp-${colleges.length}`} role="table" aria-label="Colleges side by side">
        <div className="row" role="row">
          <div className="corner" role="columnheader">
            <span className="sr-only">Fact</span>
          </div>
          {colleges.map((c) => (
            <Head key={c.slug} c={c} removeHref={compareHref(slugs.filter((s) => s !== c.slug), category)} />
          ))}
        </div>
        {rows.map((row, i) => (
          <Fragment key={row.key}>
            {row.group !== rows[i - 1]?.group && (
              <div className="row" role="row">
                <div className="grp" role="cell" aria-colspan={colleges.length + 1}>
                  {GROUP_LABEL[row.group]}
                </div>
              </div>
            )}
            <div className={row.differs ? 'row diff' : 'row'} role="row">
              <div className="lab" role="rowheader">
                {row.label}
                {row.unit === 'RANK' && data.closingRanks.year !== null && `, ${Number(data.closingRanks.year)}`}
                {row.differs && <span className="sr-only"> (different)</span>}
              </div>
              {colleges.map((c, n) => (
                <div className="cell" role="cell" key={c.slug}>
                  <Value row={row} college={c} index={n} />
                </div>
              ))}
            </div>
          </Fragment>
        ))}
      </div>
      {onlyDifferent && rows.length === 0 && (
        <p className="tbl-note" role="status">
          Nothing we have recorded is different between these colleges.
        </p>
      )}
      {empty.length > 0 && (
        <p className="tbl-note">
          Not recorded yet for these colleges: {empty.map((r) => r.label.charAt(0).toLowerCase() + r.label.slice(1)).join('; ')}.
        </p>
      )}
      {recorded.some((r) => r.unit === 'RANK') && <p className="tbl-note">{data.closingRanks.note}</p>}
    </>
  )
}

function Head({ c, removeHref }: { c: CompareCollege; removeHref: string }) {
  return (
    <div className="hd" role="columnheader">
      <h2>
        <MenuLink item={collegeLink(c)} />
      </h2>
      <p>{placeOf(c)}</p>
      {c.detailLevel === 'BASIC' && <p>Details being checked</p>}
      <Link className="cmp-remove" to={removeHref} aria-label={`Remove ${c.name}`} preventScrollReset>
        <Icon name="close" size={14} /> Remove
      </Link>
    </div>
  )
}

function Value({ row, college, index }: { row: CompareRow; college: CompareCollege; index: number }) {
  const value = row.values[index] ?? null
  if (!applies(row, college)) return <span className="muted">Does not apply</span>
  if (value === null) {
    // These rows leave out management, NRI and minority seats, so the college may still have ranks on its own page.
    if (row.unit === 'RANK') {
      return (
        <span className="muted">
          None in this list.{' '}
          <Link to={`/colleges/${college.slug}#closing-ranks`} aria-label={`See the page of ${college.name}`}>
            See its page
          </Link>
        </span>
      )
    }
    return <span className="muted">{NOT_RECORDED}</span>
  }
  const text = valueText(row, value, college)
  return isBad(row, value) ? <span className="cmp-bad">{text}</span> : text
}
