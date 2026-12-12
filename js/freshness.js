// freshness.js — the Stale rule in one place, so the loader and the view model
// cannot drift on where freshness ends.
//
// WHO CALLS THIS: js/snapshot.js (to label the loaded snapshot) and
// js/viewmodel.js (to label it again on every re-render, because a tab can sit
// open past the 45-minute mark).
//
// WHAT IT TALKS TO: nothing but `Date`. No DOM, no network — that is what lets
// the whole rule be tested with two dates and no fake timer.

// The one number that decides freshness. Changing it here changes every caller.
// 45 minutes is three missed Refresh ticks (the job runs every 15 minutes), so
// a snapshot this old means the job is failing, not merely between runs.
export const STALE_AFTER_MINUTES = 45;

/**
 * Decide whether a snapshot is too old to trust.
 *
 * @param {string} fetchedAt - ISO 8601 timestamp from the snapshot, e.g.
 *   "2026-12-12T10:14:44Z"
 * @param {Date} now - the clock to compare against; passed in rather than read
 *   from `new Date()` so tests can pin it
 * @returns {boolean} true when the snapshot is older than the Stale threshold
 *
 * Two details worth knowing as a beginner:
 *
 * - `new Date(isoString)` parses the text into a millisecond count. If the text
 *   is unparsable the result is `NaN` and every comparison with `NaN` is false,
 *   so a garbage timestamp reads as *fresh*. The snapshot loader rejects an
 *   unparsable `fetchedAt` before it ever gets here, which is what makes that
 *   safe.
 * - A timestamp in the FUTURE gives a negative age, which is also not greater
 *   than the threshold — so clock skew reads as fresh rather than stale. That
 *   is deliberate: the alternative would flag good data as stale whenever a
 *   publisher's clock ran a few seconds ahead.
 * - `now.getTime() - then.getTime()` is arithmetic on milliseconds. Subtracting
 *   two Dates directly also works (JS coerces them), but it is easy to misread,
 *   so the millisecond count is spelled out.
 */
export function isStale(fetchedAt, now) {
  const ageMs = now.getTime() - new Date(fetchedAt).getTime();
  return ageMs > STALE_AFTER_MINUTES * 60000;
}
