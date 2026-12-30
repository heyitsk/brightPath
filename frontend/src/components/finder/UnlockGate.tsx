import { useRef, type ReactNode } from 'react'
import { track } from '../../track'
import { Icon } from '../Icon'
import { fmt } from '../rank/labels'
import { useHydrated } from '../site/enquiry-form'

const TICKS = [
  'Every college that fits your rank, with its latest closing rank and checked fees',
  'Sorted by your chances: good chance, close call or stretch',
  'A free call with a counsellor',
]

/**
 * What stands in for the locked colleges, with the unlock form (`children`) in a pop-up. The form stays
 * mounted while the pop-up is closed, so closing it keeps what was typed. Once the list is unlocked the
 * page stops rendering this, which takes the pop-up away without a `close` event.
 */
export function UnlockGate({ locked, children }: { locked: number; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const hydrated = useHydrated()
  const more = `${fmt(locked)} more ${locked === 1 ? 'college' : 'colleges'}`

  function open() {
    track('unlock_click')
    dialog.current?.showModal()
    track('popup_open')
  }

  function closed() {
    track('popup_close')
    // Safari does not focus a clicked button, so the browser may have nothing to go back to.
    button.current?.focus()
  }

  return (
    <div className="gate">
      <div className="gate-top">
        <h3>
          {more} {locked === 1 ? 'matches' : 'match'} your details
        </h3>
      </div>
      {/* Bars, not text: the API does not send the locked colleges. */}
      <div className="gate-rows" aria-hidden="true">
        {Array.from({ length: Math.min(locked, 3) }, (_, i) => (
          <div key={i}>
            <span />
            <span />
          </div>
        ))}
      </div>
      <div className="gate-cta">
        <button className="btn btn-primary btn-block" type="button" ref={button} onClick={open} disabled={!hydrated} aria-haspopup="dialog">
          Unlock {more}, free
        </button>
        <p className="muted small">Free. Takes 20 seconds. Your number stays with us.</p>
      </div>
      <dialog className="unlock" ref={dialog} aria-labelledby="unlock-title" onClose={closed}>
        <button className="unlock-close" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
        <div className="unlock-body">
          <div className="unlock-why">
            <h2 id="unlock-title">Your full college list is one step away</h2>
            <ul>
              {TICKS.map((t) => (
                <li key={t}>
                  <Icon name="check" size={18} /> {t}
                </li>
              ))}
            </ul>
          </div>
          {children}
        </div>
      </dialog>
    </div>
  )
}
