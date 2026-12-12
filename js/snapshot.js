// snapshot.js — loads the Snapshot the page renders.
//
// WHO CALLS THIS: js/app.js, once, when the page starts.
//
// WHERE THE DATA COMES FROM: the copy the Refresh job publishes to the `data`
// branch, served by raw.githubusercontent.com (ADR-0002), with the checked-in
// copy under data/ as the fallback when the CDN fetch fails. A source is only
// used once parseSnapshot accepts it, so a truncated or half-written document
// falls through instead of reaching the renderer.
//
// WHAT IT TALKS TO: the network (`fetch`), and two modules — scripts/parsers.js
// for validation and js/freshness.js for the Stale flag. Both are injected or
// pure, which is why the whole fallback chain is testable without a network.
//
// BEGINNER NOTE — dependency injection: `loadSnapshot` takes `fetch` as an
// option defaulting to the browser's own. A test passes a fake function that
// returns canned text, so the test never touches the network and never becomes
// flaky. Production code passes nothing and gets the real one.

import { parseSnapshot } from "../scripts/parsers.js";
import { isStale } from "./freshness.js";

// The one place the repository is named. If this fork is ever republished under
// another account, this constant is the only thing that must change.
const REPO_RAW_ROOT = "https://raw.githubusercontent.com/cddeles/test-website/data/data";

export const REMOTE_URL = `${REPO_RAW_ROOT}/snapshot.json`;

// A relative URL, so it resolves against wherever the page is served from —
// which is how the same index.html works on a laptop and on any static host.
export const LOCAL_URL = "data/snapshot.json";

/**
 * Fetch one URL and turn it into a Snapshot, or throw.
 *
 * @param {typeof fetch} fetchImpl - the fetch to use (real or fake)
 * @param {string} url - absolute or page-relative
 * @returns {Promise<object>} the parsed snapshot
 * @throws {Error} when the response is not OK, or the body fails validation
 *
 * BEGINNER NOTE — why this throws instead of returning null: the caller is a
 * loop over fallback sources. A plain `throw` lets "this source failed" and
 * "try the next one" be the same control flow, with no sentinel values to
 * check.
 *
 * BEGINNER NOTE — two `await`s happen here, and they are the two genuinely
 * asynchronous steps: the request itself (`fetchImpl(url)`) and reading the body
 * (`response.text()`). Parsing is a plain synchronous call — `parseSnapshot`
 * returns `{ok, ...}` and does not throw — which is why it is not awaited.
 * `response.ok` is false for 404 and 500 alike, so one check covers every HTTP
 * failure.
 */
async function readSnapshot(fetchImpl, url) {
  // `cache: "no-store"` asks the browser not to reuse a cached copy: a stale
  // snapshot served from the HTTP cache would defeat the whole freshness story.
  const response = await fetchImpl(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const parsed = parseSnapshot(await response.text());
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  return parsed.snapshot;
}

/**
 * Load the first snapshot that parses, trying the published copy first and the
 * checked-in copy second.
 *
 * @param {object} [options]
 * @param {typeof fetch} [options.fetch] - injectable for tests
 * @param {string} [options.remoteUrl] - injectable for tests
 * @param {string} [options.localUrl] - injectable for tests
 * @param {Date} [options.now] - clock used for the Stale flag
 * @returns {Promise<{snapshot: object|null, source: "remote"|"local"|"none",
 *   stale: boolean}>} `snapshot` is null only when every source failed
 *
 * Order decides, not freshness: the first source that parses wins, even if the
 * other copy carries a newer `fetchedAt`. A stale remote snapshot therefore
 * beats a fresher local one, and the Stale flag reports that rather than the
 * loader going looking for a better copy. That is deliberate — the published
 * copy is the real one, and the checked-in file is only an offline fallback.
 *
 * It never throws and never rejects: a failed source is a fallback, so there is
 * no error path for the caller to handle — the empty state is data, not an
 * exception.
 */
export async function loadSnapshot({
  fetch: fetchImpl = globalThis.fetch,
  remoteUrl = REMOTE_URL,
  localUrl = LOCAL_URL,
  now = new Date(),
} = {}) {
  // Ordered pairs, so "which came first" is data rather than two near-identical
  // code paths that could drift apart. Adding a third source is one line.
  const sources = [
    ["remote", remoteUrl],
    ["local", localUrl],
  ];

  for (const [source, url] of sources) {
    try {
      const snapshot = await readSnapshot(fetchImpl, url);
      // `stale` is computed once, against the same `now` the caller passed, so
      // the loader and the view model can never disagree about freshness.
      return { snapshot, source, stale: isStale(snapshot.fetchedAt, now) };
    } catch {
      // Unreachable or invalid: the next source is the whole point of this loop.
      // The error is deliberately swallowed — a CDN 404 is expected, not a bug
      // worth logging into a console the user never opens.
    }
  }

  return { snapshot: null, source: "none", stale: false };
}
