type TrackEvent = 'see_colleges_click' | 'unlock_click' | 'popup_open' | 'code_sent' | 'lead_submit' | 'popup_close'

/** Counts a click or step in Google Analytics; does nothing while the site has no analytics script. Never send personal details. */
export function track(event: TrackEvent) {
  const { gtag } = window as { gtag?: (command: 'event', name: TrackEvent) => void }
  gtag?.('event', event)
}
