export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * "2026-10-12" or "2026-10-12T09:30:00.000Z" -> "12 Oct 2026". Plain string work on the date
 * part, so server and browser always agree (the API sends dates and full timestamps).
 */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

const INDIA_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})

/**
 * A moment in India time, e.g. "2 Nov 2026, 9:42 pm". Only for text rendered in the browser
 * (admin pages, a form's answer): server and browser Intl data may differ.
 */
export function formatDateTimeIndia(iso: string): string {
  const parts = Object.fromEntries(INDIA_TIME.formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  return `${parts.day} ${MONTHS[Number(parts.month) - 1]} ${parts.year}, ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toLowerCase()}`
}

/** Shown wherever a "checked on" date is missing, so the gap is visible. */
export const NO_DATE = 'date not recorded'

export function checkedOn(iso: string | null): string {
  return iso ? `checked ${formatDate(iso)}` : NO_DATE
}

/** Indian digit grouping: 3160000 -> "31,60,000". */
function groupIndian(n: number): string {
  const s = Math.round(Math.abs(n)).toString()
  if (s.length <= 3) return s
  const head = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${head},${s.slice(-3)}`
}

export const NBSP = '\u00a0'

/** "13950" -> "13,950", Indian grouping, no currency sign. */
export const formatNumber = (n: number) => (n < 0 ? '-' : '') + groupIndian(n)

/** "₹ 5,25,000" with a non-breaking space. */
export function formatInr(n: number): string {
  return `₹${NBSP}${groupIndian(n)}`
}

/** "₹ 31.6 lakh" for headline totals. */
export function formatLakh(n: number): string {
  const lakh = Math.round((n / 100_000) * 10) / 10
  return `₹${NBSP}${lakh} lakh`
}

const lakhValue = (n: number) => Math.round((n / 100_000) * 10) / 10

/** "₹ 22 – 55 lakh", or "₹ 0.5 lakh" when both ends are the same. */
export function formatLakhRange(min: number, max: number): string {
  const [a, b] = [lakhValue(min), lakhValue(max)]
  return a === b ? `₹${NBSP}${a} lakh` : `₹${NBSP}${a} – ${b} lakh`
}

/** Rupees below one lakh in full ("₹ 53,000"), from one lakh up in lakh ("₹ 13.5 lakh"). */
export const formatInrShort = (n: number) => (n >= 100_000 ? formatLakh(n) : formatInr(n))

/** Shown in a label/value row when the API has no value. Never a [placeholder] on a public page. */
export const NOT_RECORDED = 'Not recorded'

const CURRENCY_NAMES: Record<string, string> = {
  RUB: 'rouble',
  GEL: 'lari',
  KZT: 'tenge',
  KGS: 'som',
  UZS: 'sum',
  USD: 'US dollar',
  EUR: 'euro',
}

export const currencyName = (code: string) => CURRENCY_NAMES[code] ?? code

/** "6 years" or "58 months". The API sends whole numbers as string | number; null shows "Not recorded". */
export function courseLength(value: string | number | null): string {
  if (value == null) return NOT_RECORDED
  const months = Number(value)
  if (months % 12 === 0) return `${months / 12} years`
  return `${months} months`
}

/** "₹1.05" for an exchange rate: at least two decimals, up to four. */
export function formatRate(rate: number): string {
  const trimmed = parseFloat(rate.toFixed(4)).toString()
  const decimals = trimmed.split('.')[1]?.length ?? 0
  return `₹${decimals >= 2 ? trimmed : rate.toFixed(2)}`
}

/** True when a text field (Markdown or plain) has something to show. */
export const hasText = (text: string | null | undefined): text is string => Boolean(text && text.trim())
