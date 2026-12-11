import test from "node:test";
import assert from "node:assert/strict";

import { buildViewModel } from "../js/viewmodel.js";

// Expected values are worked out independently of the code: a quote of
// 7108.97 against a previous close of 7046.57 is +62.40, which is
// 62.40 / 7046.57 = 0.8856% -> "+0.89%".
const snapshot = {
  fetchedAt: "2026-12-11T18:40:00Z",
  quotes: [
    { symbol: "^GSPC", price: 7108.97, previousClose: 7046.57, currency: "USD" },
    { symbol: "AAPL", price: 341.54, previousClose: 341.43, currency: "USD" },
    { symbol: "BTC-USD", price: 46736.13, previousClose: 46875.61, currency: "USD" },
    { symbol: "^DJI", price: 49301.29, previousClose: 49301.29, currency: "USD" },
  ],
  headlines: [],
};

const prefs = {
  watchlist: ["^GSPC", "AAPL", "BTC-USD", "^DJI"],
  topic: "business",
  density: "comfortable",
};

const now = new Date("2026-12-11T18:45:00Z");

test("delta is the price minus the previous close, with its sign and percentage", () => {
  const { quotes } = buildViewModel(snapshot, prefs, now);
  const sp500 = quotes.find((q) => q.symbol === "^GSPC");

  assert.equal(sp500.delta, 62.4);
  assert.equal(sp500.deltaLabel, "+62.40");
  assert.equal(sp500.deltaPercentLabel, "+0.89%");
  assert.equal(sp500.direction, "up");
});

test("a fall shows as negative with a down direction", () => {
  const { quotes } = buildViewModel(snapshot, prefs, now);
  const btc = quotes.find((q) => q.symbol === "BTC-USD");

  assert.equal(btc.direction, "down");
  assert.equal(btc.deltaLabel, "-139.48");
});

test("an unchanged price is flat and shows no sign", () => {
  const { quotes } = buildViewModel(snapshot, prefs, now);
  const dow = quotes.find((q) => q.symbol === "^DJI");

  assert.equal(dow.direction, "flat");
  assert.equal(dow.deltaLabel, "0.00");
  assert.equal(dow.deltaPercentLabel, "0.00%");
});

test("known symbols read as names, unknown ones lose only the caret", () => {
  const extra = {
    fetchedAt: snapshot.fetchedAt,
    quotes: [
      ...snapshot.quotes,
      { symbol: "^IXIC", price: 23678.82, previousClose: 23334.34, currency: "USD" },
      { symbol: "^RUT", price: 2500, previousClose: 2490, currency: "USD" },
    ],
    headlines: [],
  };
  const { quotes } = buildViewModel(
    extra,
    { ...prefs, watchlist: ["^GSPC", "^IXIC", "^DJI", "BTC-USD", "AAPL", "^RUT"] },
    now,
  );
  const names = quotes.map((q) => [q.symbol, q.displaySymbol]);

  assert.deepEqual(names, [
    ["^GSPC", "S&P 500"],
    ["^IXIC", "Nasdaq"],
    ["^DJI", "Dow"],
    ["BTC-USD", "Bitcoin"],
    ["AAPL", "AAPL"],
    ["^RUT", "RUT"],
  ]);
});

test("quotes follow the watchlist order, not the snapshot order", () => {
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: ["^DJI", "AAPL", "^GSPC"] }, now);

  assert.deepEqual(quotes.map((q) => q.symbol), ["^DJI", "AAPL", "^GSPC"]);
});

test("a watched symbol missing from the snapshot is skipped, not rendered blank", () => {
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: ["AAPL", "TSLA", "^GSPC"] }, now);

  assert.deepEqual(quotes.map((q) => q.symbol), ["AAPL", "^GSPC"]);
});

test("an empty watchlist yields no quotes", () => {
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: [] }, now);

  assert.deepEqual(quotes, []);
});

test("a snapshot 44 minutes old is not stale", () => {
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-11T19:24:00Z"));

  assert.equal(meta.stale, false);
});

test("exactly 45 minutes old is not yet stale", () => {
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-11T19:25:00Z"));

  assert.equal(meta.stale, false);
});

test("a snapshot 46 minutes old is stale", () => {
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-11T19:26:00Z"));

  assert.equal(meta.stale, true);
});

test("the fetch time is shown as UTC clock time", () => {
  const { meta } = buildViewModel(snapshot, prefs, now);

  assert.equal(meta.fetchedLabel, "18:40 UTC");
});

test("a snapshot fetched on an earlier day carries its date", () => {
  // The checked-in fallback can be days old; "18:40 UTC" alone would read as today.
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-13T09:00:00Z"));

  assert.equal(meta.fetchedLabel, "11 Dec 18:40 UTC");
});
