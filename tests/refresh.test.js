// refresh.test.js — the tests for the refresh job in scripts/refresh.js.
//
// WHAT IT DEFENDS: the degrade-don't-fail rule. Every test injects `fetchText`
// (which replaces curl) and `retryDelayMs: 0` (which removes the backoff waits),
// so a throttled provider, a 403 host or a dead fallback is a fast offline test.
// The assertions are on the snapshot the job would publish — which is also why
// `refresh()` writes no files: the filesystem half is `main()`, and it is the one
// part not covered here.

import test from "node:test";
import assert from "node:assert/strict";

import { refresh } from "../scripts/refresh.js";

const QUOTE_BODY =
  '{"chart":{"result":[{"meta":{"symbol":"^GSPC","regularMarketPrice":7093.15,' +
  '"chartPreviousClose":7046.57,"currency":"USD"}}],"error":null}}';

function rss(items) {
  const body = items
    .map(
      (item, index) =>
        `<item><title>Story ${index}</title><link>https://example.com/${index}</link>` +
        `<pubDate>Fri, 11 Dec 2026 ${String(index).padStart(2, "0")}:00:00 GMT</pubDate>` +
        `${item.image ? `<media:thumbnail url="${item.image}"/>` : ""}</item>`,
    )
    .join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${body}</channel></rss>`;
}

const goodFeed = rss([{ image: "https://example.com/a.jpg" }]);

// A stand-in for curl. Its knobs: `feedFailures` is a list of URL substrings
// that answer HTTP 500, `quoteStatus` is Yahoo's status, `cnbcStatus` is the
// status for CNBC and CoinGecko, and every other URL gets a 200 with the good
// feed or the good quote.
function fakeFetch({ feedFailures = [], quoteStatus = 200, cnbcStatus = 200 } = {}) {
  return async (url) => {
    const failed = feedFailures.find((fragment) => url.includes(fragment));
    if (failed) return { status: 500, body: "" };
    if (url.includes("finance.yahoo.com")) {
      return quoteStatus === 200
        ? { status: 200, body: QUOTE_BODY }
        : { status: quoteStatus, body: "" };
    }
    if (url.includes("quote.cnbc.com")) {
      return cnbcStatus === 200
        ? {
            status: 200,
            body: JSON.stringify({
              FormattedQuoteResult: {
                FormattedQuote: [
                  { symbol: ".SPX", last: "7,093.09", change: "+45.52", currencyCode: "USD" },
                  { symbol: ".IXIC", last: "23,619.74", change: "+285.40", currencyCode: "USD" },
                  { symbol: ".DJI", last: "49,216.59", change: "+68.00", currencyCode: "USD" },
                  { symbol: "AAPL", last: "340.80", change: "-0.63", currencyCode: "USD" },
                ],
              },
            }),
          }
        : { status: cnbcStatus, body: "" };
    }
    if (url.includes("api.coingecko.com")) {
      return cnbcStatus === 200
        ? { status: 200, body: '{"bitcoin":{"usd":46813.57,"usd_24h_change":-1.3}}' }
        : { status: cnbcStatus, body: "" };
    }
    return { status: 200, body: goodFeed };
  };
}

const fixedNow = () => new Date("2026-12-11T19:20:00Z");
const fast = { retryDelayMs: 0, now: fixedNow };

// The core degrade rule: one dead Outlet must not cost the other seven.
test("a run publishes everything it fetched when one Feed fails", async () => {
  const result = await refresh({ ...fast, fetchText: fakeFetch({ feedFailures: ["bbci.co.uk/news/world"] }) });

  assert.equal(result.ok, true);
  assert.deepEqual(result.feedFailures, ["BBC world"]);
  // Seven feeds still deliver one headline each.
  assert.equal(result.snapshot.headlines.length, 7);
});

// An all-image-less feed is a real change in that Outlet, and the run should
// say so rather than publish a feed-shaped nothing.
test("a Feed whose items all lack images counts as failed, not published blank", async () => {
  const noImages = rss([{}, {}]);
  const fetchText = async (url) => {
    if (url.includes("feeds.skynews.com")) return { status: 200, body: noImages };
    return fakeFetch()(url);
  };

  const result = await refresh({ ...fast, fetchText });

  assert.equal(result.ok, true);
  assert.ok(result.feedFailures.includes("Sky News world"));
  assert.ok(result.snapshot.headlines.every((h) => h.outlet !== "Sky News"));
});

// A refusal is not throttling: the other host is still tried. Each refusal is
// recorded in `forbidden` and emitted via loud() (stderr + Actions annotation).
test("a 403 from the first Yahoo host fails over to the second, and is reported", async () => {
  const seen = [];
  const stderrLines = [];
  const stdoutLines = [];
  const origError = console.error;
  const origLog = console.log;
  const origActions = process.env.GITHUB_ACTIONS;

  const fetchText = async (url) => {
    if (url.includes("query1.finance.yahoo.com")) {
      seen.push("query1");
      return { status: 403, body: "" };
    }
    if (url.includes("query2.finance.yahoo.com")) {
      seen.push("query2");
      return { status: 200, body: QUOTE_BODY };
    }
    return fakeFetch()(url);
  };

  process.env.GITHUB_ACTIONS = "true";
  console.error = (...args) => stderrLines.push(args.join(" "));
  console.log = (...args) => stdoutLines.push(args.join(" "));

  let result;
  try {
    result = await refresh({ ...fast, fetchText });
  } finally {
    console.error = origError;
    console.log = origLog;
    if (origActions === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = origActions;
  }

  assert.equal(result.ok, true);
  assert.equal(seen.includes("query2"), true);
  assert.equal(result.forbidden.length, 5); // one refusal per symbol, query2 still answered
  assert.equal(result.quoteFailures.length, 0);
  assert.ok(stderrLines.some((line) => line.includes("ERROR") && line.includes("403")));
  assert.ok(stdoutLines.some((line) => line.startsWith("::error::") && line.includes("403")));
});

// The fallback providers are the difference between a page with prices and a
// page with dashes, so their wiring is tested end to end.
test("quotes fall back to CNBC and CoinGecko when Yahoo refuses", async () => {
  const result = await refresh({ ...fast, fetchText: fakeFetch({ quoteStatus: 403 }) });

  assert.equal(result.ok, true);
  assert.equal(result.snapshot.quotes.length, 5);
  assert.equal(result.snapshot.quotes.find((q) => q.symbol === "^DJI").price, 49216.59);
  assert.equal(result.snapshot.quotes.find((q) => q.symbol === "BTC-USD").price, 46813.57);
  // Both hosts refused for each of the five symbols.
  assert.equal(result.forbidden.length, 10);
});

// The one condition that stops publication: keeping the previous snapshot is
// better than publishing an empty left panel. Both feedFailures and
// quoteFailures remain populated with no colliding `failures` key.
test("a run with no quotes at all refuses to publish", async () => {
  const result = await refresh({
    ...fast,
    fetchText: fakeFetch({
      feedFailures: ["bbci.co.uk/news/world"],
      quoteStatus: 503,
      cnbcStatus: 503,
    }),
  });

  assert.equal(result.ok, false);
  assert.match(result.reason, /no quotes/);
  assert.deepEqual(result.feedFailures, ["BBC world"]);
  assert.deepEqual(result.quoteFailures, ["^GSPC", "^IXIC", "^DJI", "AAPL", "BTC-USD"]);
  assert.equal("failures" in result, false);
  assert.ok(Array.isArray(result.forbidden));
});

// The output contract itself: ordering, the per-feed cap, and the same
// validator the browser applies.
test("the snapshot is newest-first, capped per feed, and valid by the snapshot contract", async () => {
  const many = rss(Array.from({ length: 20 }, (_, index) => ({ image: "https://example.com/x.jpg" })));
  const fetchText = async (url) => {
    if (url.includes("finance.yahoo.com")) return { status: 200, body: QUOTE_BODY };
    return { status: 200, body: many };
  };

  const result = await refresh({ ...fast, fetchText });

  assert.equal(result.ok, true);
  assert.equal(result.snapshot.headlines.length, 8 * 12);
  const times = result.snapshot.headlines.map((h) => Date.parse(h.publishedAt));
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
  assert.equal(result.snapshot.fetchedAt, "2026-12-11T19:20:00Z");
});
