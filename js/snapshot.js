// Loads the Snapshot the page renders: the copy the Refresh job publishes to the
// `data` branch, served by raw.githubusercontent.com (ADR-0002), with the
// checked-in copy as the fallback when the CDN fetch fails. A source is only
// used once parseSnapshot accepts it, so a truncated or half-written document
// falls through instead of reaching the renderer.
//
// I/O seam: inject `fetch` and `now` to exercise it without a network or a clock.

import { parseSnapshot } from "../scripts/parsers.js";
import { isStale } from "./freshness.js";

const REPO_RAW_ROOT = "https://raw.githubusercontent.com/cddeles/test-website/data/data";

export const REMOTE_URL = `${REPO_RAW_ROOT}/snapshot.json`;
export const LOCAL_URL = "data/snapshot.json";

async function readSnapshot(fetchImpl, url) {
  const response = await fetchImpl(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const parsed = parseSnapshot(await response.text());
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  return parsed.snapshot;
}

// Resolves { snapshot, source, stale } where source is "remote", "local" or
// "none". It never throws and never rejects: a failed source is a fallback.
export async function loadSnapshot({
  fetch: fetchImpl = globalThis.fetch,
  remoteUrl = REMOTE_URL,
  localUrl = LOCAL_URL,
  now = new Date(),
} = {}) {
  const sources = [
    ["remote", remoteUrl],
    ["local", localUrl],
  ];

  for (const [source, url] of sources) {
    try {
      const snapshot = await readSnapshot(fetchImpl, url);
      return { snapshot, source, stale: isStale(snapshot.fetchedAt, now) };
    } catch {
      // Unreachable or invalid: the next source is the whole point of this loop.
    }
  }

  return { snapshot: null, source: "none", stale: false };
}
