/*
  Launch switches for public features that are hidden until they are ready. Each one is the
  single place to flip to bring its feature back; everything that depends on it reads it here.
  No imports, so routes, data files and components can all use this file.

  Country and state pages have no switch: the backend decides. A page is visible once staff
  publish it and its country or state is live (the API answers 404 otherwise).
*/

/** The "Request a call back" form in TalkToCounsellor (POST /enquiries, sent from the browser). */
export const CALLBACK_FORM_LIVE = true

/** "Add to compare" and "Compare with similar colleges" on college pages. Turn on when /compare exists. */
export const COMPARE_LIVE = false
