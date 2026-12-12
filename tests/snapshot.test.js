// snapshot.test.js — the tests for js/snapshot.js, the loader.
//
// WHAT IT DEFENDS: the fallback chain. Each test injects a fake `fetch` that
// fails or answers a canned body, so the remote-then-local ordering, the
// validation gate and the empty state are exercised with no network and no
// timing. That `loadSnapshot({ fetch })` parameter exists for these tests.

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { LOCAL_URL, REMOTE_URL, loadSnapshot } from "../js/snapshot.js";
import { parseSnapshot } from "../scripts/parsers.js";

// A snapshot shaped like the real one, small enough to read inline. The remote
// and local fetches are faked: these tests must never touch the network.
const SNAPSHOT = {
  fetchedAt: "2026-12-11T19:15:28Z",
  quotes: [{ symbol: "^GSPC", price: 7092.61, previousClose: 7046.57, currency: "USD" }],
  headlines: [
    {
      title: "A headline",
      outlet: "BBC",
      topic: "business",
      link: "https://www.bbc.co.uk/news/articles/one",
      imageUrl: "https://ichef.bbci.co.uk/one.jpg",
      publishedAt: "2026-12-11T19:10:01Z",
    },
  ],
};

const FIVE_MINUTES_LATER = new Date("2026-12-11T19:20:28Z");

function reply(body, { ok = true, status = 200 } = {}) {
  return { ok, status, text: async () => body };
}

function unreachable(message = "Failed to fetch") {
  throw new TypeError(message);
}

// Routes each URL to a fake response, so a test says only what each source does.
function fakeFetch(routes) {
  return async (url) => routes[url]();
}

// Order matters as much as validity: remote is tried first and its source
// label is what the status line prints.
test("a reachable remote snapshot is used as-is and reported as the remote source", async () => {
  const result = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => reply(JSON.stringify(SNAPSHOT)),
      [LOCAL_URL]: () => reply("should not be read"),
    }),
    now: FIVE_MINUTES_LATER,
  });

  assert.deepEqual(result.snapshot, SNAPSHOT);
  assert.equal(result.source, "remote");
  assert.equal(result.stale, false);
});

// A flaky connection must degrade to older data rather than an empty page,
// and the status line has to admit which copy it used.
test("a remote failure falls back to the checked-in snapshot and says so", async () => {
  const result = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => reply("", { ok: false, status: 404 }),
      [LOCAL_URL]: () => reply(JSON.stringify(SNAPSHOT)),
    }),
    now: FIVE_MINUTES_LATER,
  });

  assert.deepEqual(result.snapshot, SNAPSHOT);
  assert.equal(result.source, "local");
});

// Same promise, different failure: the CDN being unreachable (not just
// erroring) must not change the outcome.
test("an unreachable remote falls back to the checked-in snapshot", async () => {
  const result = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => unreachable(),
      [LOCAL_URL]: () => reply(JSON.stringify(SNAPSHOT)),
    }),
    now: FIVE_MINUTES_LATER,
  });

  assert.deepEqual(result.snapshot, SNAPSHOT);
  assert.equal(result.source, "local");
});

// Validity, not just reachability — a 200 response with a truncated body is the
// realistic CDN failure.
test("a remote snapshot that is not valid JSON falls back rather than throwing", async () => {
  const result = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => reply('{"fetchedAt": "2026-12-11T19:15:28Z", "quotes": ['),
      [LOCAL_URL]: () => reply(JSON.stringify(SNAPSHOT)),
    }),
    now: FIVE_MINUTES_LATER,
  });

  assert.deepEqual(result.snapshot, SNAPSHOT);
  assert.equal(result.source, "local");
});

// Parses as JSON but fails the contract: same fallback, no exception.
test("a remote snapshot with the wrong shape falls back", async () => {
  const result = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => reply(JSON.stringify({ ...SNAPSHOT, fetchedAt: "not a time" })),
      [LOCAL_URL]: () => reply(JSON.stringify(SNAPSHOT)),
    }),
    now: FIVE_MINUTES_LATER,
  });

  assert.deepEqual(result.snapshot, SNAPSHOT);
  assert.equal(result.source, "local");
});

// The empty state is data, not an error path — the caller handles one case.
test("neither source available yields an explicit no-data result, not a throw", async () => {
  const result = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => unreachable(),
      [LOCAL_URL]: () => unreachable(),
    }),
    now: FIVE_MINUTES_LATER,
  });

  assert.deepEqual(result, { snapshot: null, source: "none", stale: false });
});

// Two invalid sources must not produce a partially-trusted result.
test("an invalid remote and an invalid local snapshot also yield no data", async () => {
  const result = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => reply("not json"),
      [LOCAL_URL]: () => reply(JSON.stringify({ quotes: "nope" })),
    }),
    now: FIVE_MINUTES_LATER,
  });

  assert.deepEqual(result, { snapshot: null, source: "none", stale: false });
});

// The loader, not just the view model, computes Stale — same boundary rule.
test("exactly 45 minutes old is not stale", async () => {
  const { stale } = await loadSnapshot({
    fetch: fakeFetch({ [REMOTE_URL]: () => reply(JSON.stringify(SNAPSHOT)) }),
    now: new Date("2026-12-11T20:00:28Z"),
  });

  assert.equal(stale, false);
});

// One minute past the line, and the loaded result says so.
test("46 minutes old is stale", async () => {
  const { stale } = await loadSnapshot({
    fetch: fakeFetch({ [REMOTE_URL]: () => reply(JSON.stringify(SNAPSHOT)) }),
    now: new Date("2026-12-11T20:01:28Z"),
  });

  assert.equal(stale, true);
});

// An offline copy older than the threshold must read as Stale — 1 h 44 min in
// this case, so the ordinary past-45-minutes state, not a day-old one. That is
// the state the flag has to catch: same day, not current.
test("the fallback snapshot's own age drives the stale flag", async () => {
  const { stale } = await loadSnapshot({
    fetch: fakeFetch({
      [REMOTE_URL]: () => unreachable(),
      [LOCAL_URL]: () => reply(JSON.stringify(SNAPSHOT)),
    }),
    now: new Date("2026-12-11T21:00:00Z"),
  });

  assert.equal(stale, true);
});

// The committed fallback is data the app ships with, so it is held to the same
// contract as anything fetched.
test("the checked-in fallback snapshot is a valid snapshot", async () => {
  const text = await readFile(new URL("../data/snapshot.json", import.meta.url), "utf8");
  const parsed = parseSnapshot(text);

  assert.equal(parsed.ok, true, parsed.errors?.join("; "));
});

// The published location is a constant in the module; this pins it so a
// refactor cannot silently point the page at a dead URL.
test("the remote URL is the data branch on raw.githubusercontent.com", () => {
  assert.match(REMOTE_URL, /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/data\/data\/snapshot\.json$/);
  assert.equal(LOCAL_URL, "data/snapshot.json");
});
