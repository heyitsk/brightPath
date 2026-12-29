import { useSyncExternalStore } from 'react'
import { useDisclaimer, useSiteConfig } from './config'

// What the enquiry form and the form with a phone code share, apart from the fields (enquiry-fields.tsx).

export type Problem = { top: string; extra: string[]; fields: Partial<Record<string, string>> }

/** A problem that belongs to no field. */
export const topProblem = (top: string): Problem => ({ top, extra: [], fields: {} })

/** The API's field messages: those with an input on the form (`known`) go beside it, the rest to the top. */
export function fieldProblems(top: string, fields: Record<string, string>, known: readonly string[]): Problem {
  const problem: Problem = { top, extra: [], fields: {} }
  for (const [path, message] of Object.entries(fields)) {
    if (known.includes(path)) problem.fields[path] = message
    else problem.extra.push(message)
  }
  return problem
}

const noSubscribe = () => () => {}
/**
 * Until React runs, a click would make the browser send the form itself, as a GET that puts the name
 * and number in the address. Buttons stay disabled until this is true (Enter is blocked too).
 */
export const useHydrated = () => useSyncExternalStore(noSubscribe, () => true, () => false)

/** The consent text with the brand filled in; until the brand is decided, "us" reads naturally in its place. */
export function useConsentText() {
  const consent = useDisclaimer('ENQUIRY_CONSENT')
  const brand = useSiteConfig().brand.name ?? 'us'
  return consent && consent.replaceAll('{brandName}', brand)
}

/** Ties an input to its error message for screen readers. */
export const describe = (name: string, error?: string) =>
  error ? { 'aria-invalid': true as const, 'aria-describedby': `enq-${name}-err` } : {}
