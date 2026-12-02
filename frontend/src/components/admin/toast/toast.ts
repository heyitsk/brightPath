import { createContext, useContext, useEffect, useRef } from 'react'

/** `info`: neutral, nothing went wrong (e.g. "Nothing was changed."); closes by itself like success. */
export type ToastTone = 'success' | 'info' | 'error'
export type ToastInput = { tone: ToastTone; message: string }

/** Set by `<ToastProvider>` in the admin layout. Outside it, showing a toast does nothing. */
export const ToastContext = createContext<(toast: ToastInput) => void>(() => {})

/** Shows a save result in the admin toast (bottom right). */
export const useToast = () => useContext(ToastContext)

/**
 * Shows `toast` once each time `trigger` changes: pass the action's result (a new object per save) or
 * the `?saved=` value after a redirect. A re-render with the same result shows nothing new.
 */
export function useResultToast(trigger: unknown, toast: ToastInput | null | undefined | false) {
  const show = useToast()
  const latest = useRef(toast)
  useEffect(() => {
    latest.current = toast
  })
  useEffect(() => {
    if (trigger && latest.current) show(latest.current)
  }, [trigger, show])
}

/** What every admin form says when a save would send nothing. */
export const NOTHING_CHANGED = 'Nothing was changed.'

export const success = (message: string): ToastInput => ({ tone: 'success', message })
export const info = (message: string): ToastInput => ({ tone: 'info', message })
/** A result that was not saved. "Nothing was changed." is not a problem, so it gets the neutral tone. */
export const failure = (message: string): ToastInput =>
  message === NOTHING_CHANGED ? info(message) : { tone: 'error', message }

/**
 * Short summary of a refused save. With field errors (still shown under each field): "Not saved:
 * 2 fields need fixing." Otherwise the message itself (the API's words, or "Nothing was changed.").
 * `notes`: problems that belong to no field on the form, added after.
 */
export function failureMessage(
  result: { formError?: string; fieldErrors?: Record<string, string> },
  notes: string[] = [],
  what: [string, string] = ['field', 'fields'],
): string {
  const n = Object.keys(result.fieldErrors ?? {}).length
  const head =
    n > 0
      ? `Not saved: ${n} ${n === 1 ? `${what[0]} needs` : `${what[1]} need`} fixing.`
      : result.formError || 'Not saved. Please try again.'
  return [head, ...notes].filter(Boolean).join(' ')
}
