import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { ToastContext, type ToastInput } from './toast'

const SUCCESS_MS = 5000

type Shown = ToastInput & { id: number; path: string }

/**
 * The admin's save-result toast: one at a time, fixed bottom right (full width on phones).
 * Success and info go after 5 seconds (paused while the pointer or focus is on it); an error stays
 * until closed. Both live regions are always in the page, so screen readers announce what is put in them.
 * A toast belongs to the page it was shown on and is not shown after moving to another page.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  // A layout effect, not a plain one: a page's own effects run before this component's, but after
  // every layout effect, so a page that shows a toast right after a redirect finds the new path here.
  const path = useRef(pathname)
  useLayoutEffect(() => {
    path.current = pathname
  }, [pathname])

  const [toast, setToast] = useState<Shown | null>(null)
  const nextId = useRef(0)
  const show = useCallback((t: ToastInput) => {
    nextId.current += 1
    setToast({ ...t, id: nextId.current, path: path.current })
  }, [])
  const close = () => setToast(null)

  // Paused for one toast only, so the next one still closes by itself.
  const [pausedId, setPausedId] = useState<number | null>(null)
  const shown = toast && toast.path === pathname ? toast : null
  const id = shown?.id
  const autoClose = shown !== null && shown.tone !== 'error' && pausedId !== id
  useEffect(() => {
    if (!autoClose) return
    const timer = window.setTimeout(() => setToast((t) => (t?.id === id ? null : t)), SUCCESS_MS)
    return () => window.clearTimeout(timer)
  }, [autoClose, id])

  const box = shown && (
    <div
      className={shown.tone === 'success' ? 'adm-toast' : shown.tone === 'info' ? 'adm-toast info' : 'adm-toast err'}
      onMouseEnter={() => setPausedId(shown.id)}
      onMouseLeave={() => setPausedId(null)}
      onFocus={() => setPausedId(shown.id)}
      onBlur={() => setPausedId(null)}
    >
      <p>{shown.message}</p>
      <button type="button" className="adm-toast-close" onClick={close} aria-label="Close message">
        <span aria-hidden="true">×</span>
      </button>
    </div>
  )

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="adm-toasts">
        <div role="status" aria-live="polite" aria-atomic="true">
          {shown && shown.tone !== 'error' && box}
        </div>
        <div role="alert" aria-atomic="true">
          {shown?.tone === 'error' && box}
        </div>
      </div>
    </ToastContext.Provider>
  )
}
