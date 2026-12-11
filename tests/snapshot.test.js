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

test("exactly 45 minutes old is not stale", async () => {
  const { stale } = await loadSnapshot({
    fetch: fakeFetch({ [REMOTE_URL]: () => reply(JSON.stringify(SNAPSHOT)) }),
    now: new Date("2026-12-11T20:00:28Z"),
  });

  assert.equal(stale, false);
});

test("46 minutes old is stale", async () => {
  const { stale } = await loadSnapshot({
    fetch: fakeFetch({ [REMOTE_URL]: () => reply(JSON.stringify(SNAPSHOT)) }),
    now: new Date("2026-12-11T20:01:28Z"),
  });

  assert.equal(stale, true);
});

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

test("the checked-in fallback snapshot is a valid snapshot", async () => {
  const text = await readFile(new URL("../data/snapshot.json", import.meta.url), "utf8");
  const parsed = parseSnapshot(text);

  assert.equal(parsed.ok, true, parsed.errors?.join("; "));
});

test("the remote URL is the data branch on raw.githubusercontent.com", () => {
  assert.match(REMOTE_URL, /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/data\/data\/snapshot\.json$/);
  assert.equal(LOCAL_URL, "data/snapshot.json");
});
