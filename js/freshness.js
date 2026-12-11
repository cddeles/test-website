// The Stale rule in one place, so the loader and the view model cannot drift on
// where freshness ends.

export const STALE_AFTER_MINUTES = 45;

export function isStale(fetchedAt, now) {
  const ageMs = now.getTime() - new Date(fetchedAt).getTime();
  return ageMs > STALE_AFTER_MINUTES * 60000;
}
