import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { publicBrowserApi } from '../../api/client.public.browser'
import { safeCall } from '../../api/errors'
import { collegeLink } from '../../data/navigation'
import { quotaText, type Quota } from '../college/closing-rank-labels'
import { Icon } from '../Icon'
import { fmt, formatRange, num } from '../rank/labels'
import { Estimate } from '../shared/Estimate'
import { formatInrShort, NOT_RECORDED } from '../shared/format'
import { useSiteConfig } from '../site/config'
import { clearUnlock, phoneLine, readUnlock } from '../site/enquiry'
import { EnquiryForm, type Received } from '../site/EnquiryForm'
import { MenuLink } from '../site/MenuLink'
import { enquiryContext, toBody, type FinderItem, type FinderQuery, type FinderResponse } from './finder'
import { PhoneCodeForm } from './PhoneCodeForm'

/** The full list, once the student has left their details. `next` is the cursor of the following page. */
type Full = { items: FinderItem[]; next: string | null }
/** `start`: the first page of the full list has not been asked for yet; it loads as soon as there is a token. */
type Status = 'start' | 'idle' | 'loading' | 'failed'

/** For useSyncExternalStore: the kept token is read again on every render, so nothing has to announce a change. */
const noSubscribe = () => () => {}

async function fetchFull(query: FinderQuery, token: string, cursor?: string): Promise<FinderResponse | null> {
  const result = await safeCall(
    publicBrowserApi.POST('/finder/search', {
      body: toBody(query, cursor),
      params: { header: { 'x-unlock-token': token } },
    }),
  )
  return (result as { data?: FinderResponse }).data ?? null
}

const colleges = (n: number) => (n === 1 ? 'college' : 'colleges')

/**
 * One search's results. The website's server asks without an unlock token, so the page starts with the
 * free results; a student who has left their details gets the rest from the browser, where the token is kept.
 * Render it with a key per search.
 */
export function FinderResults({ query, data }: { query: FinderQuery; data: FinderResponse }) {
  const total = num(data.india.totalMatched)
  const { phoneOtp } = useSiteConfig().finder
  const [full, setFull] = useState<Full | null>(null)
  const [status, setStatus] = useState<Status>('start')
  const [received, setReceived] = useState<Received | null>(null)
  const kept = useSyncExternalStore(noSubscribe, readUnlock, () => null)
  // The form's own token also covers a browser that keeps nothing.
  const token = received?.data.unlockToken ?? kept
  const items = full?.items ?? data.india.items
  const hasLocked = num(data.india.locked) > 0

  function show(answer: FinderResponse | null, before: FinderItem[]) {
    if (!answer) return setStatus('failed')
    setStatus('idle')
    if (num(answer.india.locked) > 0) {
      // The token was refused (run out, or no longer valid): ask for the details again.
      clearUnlock()
      setReceived(null)
    } else setFull({ items: [...before, ...answer.india.items], next: answer.india.nextCursor })
  }

  // A token (kept from before, or just received) opens the full list.
  useEffect(() => {
    if (!hasLocked || !token) return
    let current = true
    void fetchFull(query, token).then((answer) => current && show(answer, []))
    return () => {
      current = false
    }
  }, [hasLocked, token, query])

  const unlockForm = {
    context: enquiryContext(query, data.india.items),
    submitLabel: `Show all ${fmt(total)} colleges`,
    onReceived: (r: Received) => {
      setStatus('start')
      setReceived(r)
    },
  }

  /** The next page, or the first one again after it failed. */
  async function more() {
    if (!token) return setStatus('idle')
    setStatus('loading')
    show(await fetchFull(query, token, full?.next ?? undefined), full?.items ?? [])
  }

  if (total === 0) return <NoResults query={query} data={data} />

  const loading = status === 'loading' || (status === 'start' && hasLocked && token !== null)
  const gated = hasLocked && !full && !loading && status !== 'failed'
  return (
    <>
      <div className="summary">
        <h2>
          {fmt(total)} {colleges(total)} {total === 1 ? 'matches' : 'match'}
        </h2>
        <span className="muted small">Best colleges within your reach first</span>
      </div>
      <Understood data={data} />
      <RankUsed data={data} items={items} />
      <Estimate text={data.meta.disclaimer.text} disclaimer={data.meta.disclaimer.key} />
      {received && full && <Thanks received={received} />}
      {items.some((i) => i.fit === 'STRETCH') && (
        <div className="callout">
          <h3>Nothing matched your likely rank</h3>
          <p>These colleges closed a little above it last time. Treat them as a stretch.</p>
        </div>
      )}
      <h3 className="group-h">
        <Icon name="flag" /> In India{' '}
        <span className="count" role="status">
          {fmt(items.length)} of {fmt(total)} shown
        </span>
      </h3>
      <ul className="records">
        {items.map((i) => (
          <ResultCard key={i.college.slug} item={i} />
        ))}
      </ul>
      {gated && (
        <div className="gate">
          <div className="gate-top">
            <h3>
              {fmt(data.india.locked)} more {colleges(num(data.india.locked))} match your details
            </h3>
            <p>
              {phoneOtp ? 'Confirm your mobile number' : 'Leave your name and number'} to see the full list. A counsellor gets your
              details, so they can help on the first call.
            </p>
          </div>
          {phoneOtp ? <PhoneCodeForm {...unlockForm} /> : <EnquiryForm source="FINDER_UNLOCK" {...unlockForm} />}
        </div>
      )}
      {loading && (
        <p className="more" role="status">
          Loading {full ? 'more colleges' : 'your full list'}…
        </p>
      )}
      {status === 'failed' && (
        <div className="callout" role="alert">
          <h3>We could not load the {full ? 'next colleges' : 'full list'}</h3>
          <p>
            {received && !full && 'We have your details, so you do not need to send them again. '}
            Check your connection, wait a moment and try again.
          </p>
          <button className="btn btn-secondary" type="button" onClick={more}>
            Try again
          </button>
        </div>
      )}
      {full?.next && status === 'idle' && (
        <button className="btn btn-secondary btn-block more" type="button" onClick={more}>
          Show more colleges
        </button>
      )}
    </>
  )
}

/** After the unlock form: what happens next, above the list it opened. */
function Thanks({ received }: { received: Received }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return (
    <div className="callout" role="status" tabIndex={-1} ref={ref}>
      <h3>
        <Icon name="check" /> Your full list is open
      </h3>
      <p>
        Thanks{received.name ? `, ${received.name}` : ''}. A counsellor will call you on {phoneLine(received.phone)}.
      </p>
    </div>
  )
}

/** What the search box was read as, what could not be used, and the API's own notes. */
function Understood({ data }: { data: FinderResponse }) {
  const { interpretedAs, unparsed, notes } = data
  if (!interpretedAs.length && !unparsed.length && !notes.length) return null
  return (
    <div className="understood">
      {interpretedAs.length > 0 && (
        <p>
          <span className="muted">From your words:</span>
          {interpretedAs.map((c) => (
            <span className="mark" key={`${c.type}-${c.label}`}>
              {c.label}
            </span>
          ))}
        </p>
      )}
      {unparsed.length > 0 && <p className="muted small">We could not use: {unparsed.join(', ')}</p>}
      {notes.map((n) => (
        <p className="muted small" key={n}>
          {n}
        </p>
      ))}
    </div>
  )
}

/** The rank the colleges were matched on. The year note is said once here instead of on every card. */
function RankUsed({ data, items }: { data: FinderResponse; items: FinderItem[] }) {
  const { rankRange, rankGiven, basisYear } = data.student
  if (!rankRange) return null
  const otherYear = items.some((i) => i.reasons.some((r) => r.code === YEAR_DIFFERS))
  return (
    <div className="carry">
      <Icon name="chart" size={18} />
      <span>
        {rankGiven ? 'Your All-India Rank' : 'Your likely All-India Rank'}: <b>{formatRange(rankRange)}</b>
        {!rankGiven && basisYear !== null && ` (NEET ${num(basisYear)} data)`}
        {otherYear && '. Closing ranks below are from another year, so treat each match as an estimate.'}
      </span>
    </div>
  )
}

const YEAR_DIFFERS = 'NEET_YEAR_DIFFERS'
/** Said elsewhere: the year once above the list, missing fees in the card's fees. */
const SHOWN_ELSEWHERE = new Set([YEAR_DIFFERS, 'FEES_NOT_CHECKED_YET'])

const FIT = {
  LIKELY: { label: 'Good chance', tone: 'green' },
  CLOSE: { label: 'Close call', tone: 'navy' },
  STRETCH: { label: 'Stretch', tone: 'grey' },
} as const

const OWNERSHIP = { GOVERNMENT: 'Government', PRIVATE: 'Private', DEEMED: 'Deemed university', TRUST: 'Trust' } as const

function ResultCard({ item }: { item: FinderItem }) {
  const { college: c, compared, fit } = item
  const place = [
    [c.city, c.state?.name].filter(Boolean).join(', '),
    c.ownership && OWNERSHIP[c.ownership],
    quotaText(compared.quota as Quota, compared.quotaLabel),
  ]
  const seat = `${compared.category === 'OPEN' ? '' : `${compared.categoryLabel} `}${compared.isPwd ? 'PwD ' : ''}closing rank`
  return (
    <li className="record">
      <div>
        <h3>
          <MenuLink item={collegeLink(c)} />
        </h3>
        <p className="place">{place.filter(Boolean).join(' · ')}</p>
        <div className="marks">
          <span className={`mark ${FIT[fit].tone}`}>{FIT[fit].label}</span>
        </div>
        {item.reasons
          .filter((r) => !SHOWN_ELSEWHERE.has(r.code))
          .map((r) => (
            <p className="why" key={r.code}>
              <Icon name="info" size={16} />
              <span>{r.text}</span>
            </p>
          ))}
      </div>
      <dl className="facts">
        <div>
          <dt>
            {seat[0].toUpperCase() + seat.slice(1)}, {num(compared.year)}
          </dt>
          <dd>{fmt(compared.closingRank)}</dd>
        </div>
        <div>
          <dt>Total fees</dt>
          <dd>{c.totalCourseFeeInr !== null ? formatInrShort(num(c.totalCourseFeeInr)) : 'Not checked yet'}</dd>
        </div>
        <div>
          <dt>MBBS seats</dt>
          <dd>{c.mbbsSeats !== null ? fmt(c.mbbsSeats) : NOT_RECORDED}</dd>
        </div>
      </dl>
      <div className="actions">
        <MenuLink className="btn btn-secondary" item={collegeLink(c, 'Details')} aria-label={`Details: ${c.name}`} />
      </div>
    </li>
  )
}

/** Nothing to list: below the cut-off, no rank for the score, or no college matched. */
function NoResults({ query, data }: { query: FinderQuery; data: FinderResponse }) {
  const narrowed = Boolean(query.budget || query.types.length || query.inState || query.q)
  const [title, text] =
    data.outcome === 'BELOW_CUTOFF'
      ? [
          'Below the qualifying cut-off',
          `This score is below the ${data.student.basisYear !== null ? `${num(data.student.basisYear)} ` : ''}NEET qualifying cut-off for your category, so there are no colleges to show.`,
        ]
      : data.outcome === 'NO_RANK_DATA'
        ? ['We could not work out a rank', 'There is no rank data for this score. If you know your All-India Rank, search with that instead.']
        : [
            'No college matched',
            `No college in our list matched past closing ranks for your details. ${narrowed ? 'Try a higher budget, more types of college or any state.' : 'A counsellor can go through your other options with you.'}`,
          ]
  return (
    <>
      <Understood data={data} />
      <RankUsed data={data} items={[]} />
      <div className="callout" role="status" style={{ margin: 0 }}>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </>
  )
}
