// viewmodel.test.js — the tests for js/viewmodel.js, the single front-end seam.
//
// WHY THESE TESTS LOOK LIKE THIS: every test builds a view model from a snapshot
// and a set of preferences, then asserts on the plain object that comes back.
// Nothing here touches the DOM, a clock or the network, which is exactly why the
// seam exists — the page's decisions are testable without a browser.
//
// HOW TO READ ONE: the test name is the behaviour; the body arranges a snapshot
// (usually a small literal), acts with one `buildViewModel` call, and asserts on
// the result. Expected values are worked out by hand rather than by running the
// code, so a test that agrees with the code for the wrong reason shows up as a
// mismatch when the arithmetic is rechecked.
//
// `now` is passed to every call on purpose: it is the only argument that would
// otherwise come from the wall clock, and a test that omits it passes or fails
// depending on the day it runs.
//
// The literals at the top (snapshot, prefs, now) and mid-file (newsSnapshot,
// topicSnapshot) are shared arrangements, not assertions: each exists so several
// tests can talk about the same panel without repeating a dozen headlines.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

// The core arithmetic of the quote panel: absolute delta, percent, and direction.
test("delta is the price minus the previous close, with its sign and percentage", () => {
  const { quotes } = buildViewModel(snapshot, prefs, now);
  const sp500 = quotes.find((q) => q.symbol === "^GSPC");

  assert.equal(sp500.delta, 62.4);
  assert.equal(sp500.deltaLabel, "+62.40");
  assert.equal(sp500.deltaPercentLabel, "+0.89%");
  assert.equal(sp500.direction, "up");
});

// Signs are the whole point of the Delta: a fall must not render as a rise.
test("a fall shows as negative with a down direction", () => {
  const { quotes } = buildViewModel(snapshot, prefs, now);
  const btc = quotes.find((q) => q.symbol === "BTC-USD");

  assert.equal(btc.direction, "down");
  assert.equal(btc.deltaLabel, "-139.48");
});

// Flat is its own state, not a small up: no "+", no "-", no colour.
test("an unchanged price is flat and shows no sign", () => {
  const { quotes } = buildViewModel(snapshot, prefs, now);
  const dow = quotes.find((q) => q.symbol === "^DJI");

  assert.equal(dow.direction, "flat");
  assert.equal(dow.deltaLabel, "0.00");
  assert.equal(dow.deltaPercentLabel, "0.00%");
});

// ^GSPC must read as "S&P 500", not as machine noise; an unknown index loses
// only its caret so it still reads as a code a human typed.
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

// Entry order is display order — nothing else orders the panel, so the order
// the user added symbols in is the only signal there is.
test("quotes follow the watchlist order, not the snapshot order", () => {
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: ["^DJI", "AAPL", "^GSPC"] }, now);

  assert.deepEqual(quotes.map((q) => q.symbol), ["^DJI", "AAPL", "^GSPC"]);
});

// The row exists so the editor can remove the entry. Dropping it here would
// strand a symbol the user could no longer delete.
test("a watched symbol with no quote still gets a row, so it can be removed", () => {
  // The editor has to show every entry: a row that is filtered out here could
  // never be removed. "not in this snapshot" is the price column's story.
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: ["AAPL", "TSLA", "^GSPC"] }, now);

  assert.deepEqual(quotes.map((q) => q.symbol), ["AAPL", "TSLA", "^GSPC"]);
  const missing = quotes[1];
  assert.equal(missing.hasQuote, false);
  assert.equal(missing.displaySymbol, "TSLA");
  assert.equal(missing.priceLabel, "—");
  assert.equal(missing.changeText, "not in this snapshot");
  assert.equal(missing.rowLabel, "TSLA, no quote in this snapshot");
  assert.ok(quotes[0].hasQuote && quotes[2].hasQuote);
});

// Every string is composed in the view model so the renderer has no branches;
// this pins the two composed strings the row actually prints.
test("a quoted row carries the composed change text and label, not parts", () => {
  // The renderer prints these strings as-is: composing them here is what keeps
  // it free of branches.
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: ["^GSPC"] }, now);
  const [sp500] = quotes;

  assert.equal(sp500.changeText, "+62.40 (+0.89%)");
  assert.equal(sp500.rowLabel, "S&P 500 7,108.97, up +62.40, +0.89%");
});

// A duplicate can reach storage by a path the editor does not control; it must
// not become two identical rows.
test("a watchlist stored with duplicates renders one row per symbol", () => {
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: ["AAPL", "^GSPC", "AAPL"] }, now);

  assert.deepEqual(quotes.map((q) => q.symbol), ["AAPL", "^GSPC"]);
});

// Deleting every symbol is allowed: an empty panel, not an error.
test("an empty watchlist yields no quotes", () => {
  const { quotes } = buildViewModel(snapshot, { ...prefs, watchlist: [] }, now);

  assert.deepEqual(quotes, []);
});

// Boundary tests for the 45-minute rule, from both sides plus the exact edge.
test("a snapshot 44 minutes old is not stale", () => {
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-11T19:24:00Z"));

  assert.equal(meta.stale, false);
});

// The edge itself: 45:00 is not yet stale — the rule is "older than", not "at".
test("exactly 45 minutes old is not yet stale", () => {
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-11T19:25:00Z"));

  assert.equal(meta.stale, false);
});

// One minute past the line, and the flag must flip.
test("a snapshot 46 minutes old is stale", () => {
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-11T19:26:00Z"));

  assert.equal(meta.stale, true);
});

// The status line speaks UTC, because the snapshot's timestamp is UTC.
test("the fetch time is shown as UTC clock time", () => {
  const { meta } = buildViewModel(snapshot, prefs, now);

  assert.equal(meta.fetchedLabel, "18:40 UTC");
});

// A bare clock time on day-old data would read as today's — and the fallback
// snapshot can legitimately be days old.
test("a snapshot fetched on an earlier day carries its date", () => {
  // The checked-in fallback can be days old; "18:40 UTC" alone would read as today.
  const { meta } = buildViewModel(snapshot, prefs, new Date("2026-12-13T09:00:00Z"));

  assert.equal(meta.fetchedLabel, "11 Dec 18:40 UTC");
});

// --- Headlines -----------------------------------------------------------

const headline = (overrides) => ({
  title: "A headline",
  outlet: "BBC",
  topic: "business",
  link: "https://example.com/story",
  imageUrl: "https://example.com/story.jpg",
  publishedAt: "2026-12-11T18:20:00Z",
  ...overrides,
});

const newsSnapshot = {
  fetchedAt: snapshot.fetchedAt,
  quotes: [],
  headlines: [
    headline({ title: "Markets rally on rate-cut hopes", publishedAt: "2026-12-11T18:20:00Z" }),
    headline({
      title: "Older business headline",
      outlet: "Sky News",
      link: "https://example.com/older",
      imageUrl: "https://example.com/older.jpg",
      publishedAt: "2026-12-10T09:00:00Z",
    }),
    headline({
      title: "World headline",
      topic: "world",
      link: "https://example.com/world",
      publishedAt: "2026-12-11T18:30:00Z",
    }),
    headline({
      title: "Business headline with no picture",
      link: "https://example.com/no-picture",
      imageUrl: "",
      publishedAt: "2026-12-11T17:00:00Z",
    }),
  ],
};

// The news panel shows one Topic at a time; everything else is dropped.
test("headlines are filtered to the selected topic", () => {
  const { headlines } = buildViewModel(newsSnapshot, prefs, now);

  assert.deepEqual(headlines.map((h) => h.title), [
    "Markets rally on rate-cut hopes",
    "Business headline with no picture",
    "Older business headline",
  ]);
});

// Feed order is not guaranteed, so the sort is asserted against the array that
// came out rather than against the input order.
test("headlines are ordered newest first regardless of snapshot order", () => {
  const { headlines } = buildViewModel(newsSnapshot, prefs, now);
  const times = headlines.map((h) => Date.parse(h.publishedAt));

  assert.deepEqual(times, [...times].sort((a, b) => b - a));
});

// A partial preferences object must still render something.
test("the topic defaults to business when none is selected", () => {
  const { headlines } = buildViewModel(newsSnapshot, { watchlist: [] }, now);

  assert.ok(headlines.length > 0);
  assert.ok(headlines.every((h) => h.title !== "World headline"));
});

// Provenance and the click target survive the trip into the view model.
test("each headline carries its outlet, link and image", () => {
  const { headlines } = buildViewModel(newsSnapshot, prefs, now);
  const rally = headlines.find((h) => h.title === "Markets rally on rate-cut hopes");

  assert.equal(rally.outlet, "BBC");
  assert.equal(rally.link, "https://example.com/story");
  assert.equal(rally.imageUrl, "https://example.com/story.jpg");
  assert.equal(rally.hasImage, true);
});

// A missing image is normal (some feeds carry none); it draws a placeholder
// rather than losing the story.
test("a headline with no image is marked for a placeholder, not dropped", () => {
  const { headlines } = buildViewModel(newsSnapshot, prefs, now);
  const noPicture = headlines.find((h) => h.link === "https://example.com/no-picture");

  assert.ok(noPicture, "the image-less headline is still rendered");
  assert.equal(noPicture.hasImage, false);
  assert.equal(noPicture.imageUrl, "");
});

// The whole ladder in one table: just now, minutes, hours, one day, days.
test("relative publication time scales from minutes to days", () => {
  const cases = [
    ["2026-12-11T18:44:30Z", "just now"],
    ["2026-12-11T18:05:00Z", "40 min ago"],
    ["2026-12-11T17:00:00Z", "1 hr ago"],
    ["2026-12-11T09:00:00Z", "9 hr ago"],
    ["2026-12-10T09:00:00Z", "1 day ago"],
    ["2026-12-09T09:00:00Z", "2 days ago"],
  ];
  const headings = cases.map(([publishedAt], index) =>
    headline({ title: `Headline ${index}`, publishedAt }),
  );
  const { headlines } = buildViewModel(
    { fetchedAt: snapshot.fetchedAt, quotes: [], headlines: headings },
    prefs,
    now,
  );

  const labels = new Map(headlines.map((h) => [h.publishedAt, h.timeLabel]));
  for (const [publishedAt, expected] of cases) {
    assert.equal(labels.get(publishedAt), expected, `for ${publishedAt}`);
  }
});

// Long headlines are shortened for layout, but the full text is kept for the
// tooltip and the screen-reader label.
test("a very long title is truncated with an ellipsis and keeps its full text", () => {
  const fullTitle = "A".repeat(300);
  const { headlines } = buildViewModel(
    { fetchedAt: snapshot.fetchedAt, quotes: [], headlines: [headline({ title: fullTitle })] },
    prefs,
    now,
  );
  const [headlineView] = headlines;

  assert.ok(headlineView.title.length < fullTitle.length, "the rendered title is shortened");
  assert.ok(headlineView.title.endsWith("…"), "the shortened title ends in an ellipsis");
  assert.equal(headlineView.fullTitle, fullTitle);
});

// A title under the limit must not acquire an ellipsis or a trailing space.
test("a title that already fits is shown unchanged", () => {
  const title = "A short headline";
  const { headlines } = buildViewModel(
    { fetchedAt: snapshot.fetchedAt, quotes: [], headlines: [headline({ title })] },
    prefs,
    now,
  );

  assert.equal(headlines[0].title, title);
  assert.equal(headlines[0].fullTitle, title);
});

// A Topic with no stories is an empty list, not an error.
test("an empty topic yields no headlines", () => {
  const { headlines } = buildViewModel(
    { fetchedAt: snapshot.fetchedAt, quotes: [], headlines: [] },
    prefs,
    now,
  );

  assert.deepEqual(headlines, []);
});

// --- Topic selector ------------------------------------------------------

// Four fixed topics (GLOSSARY: Business, World, Technology, Politics). The
// selector is a single control; its labels and the default are decided here so
// the renderer only prints them.
const topicSnapshot = {
  fetchedAt: snapshot.fetchedAt,
  quotes: snapshot.quotes,
  headlines: [
    headline({ title: "Business story", topic: "business", publishedAt: "2026-12-11T18:20:00Z" }),
    headline({
      title: "World story",
      topic: "world",
      link: "https://example.com/world-story",
      publishedAt: "2026-12-11T18:25:00Z",
    }),
    headline({
      title: "Technology story",
      topic: "technology",
      link: "https://example.com/tech-story",
      publishedAt: "2026-12-11T18:30:00Z",
    }),
    headline({
      title: "Politics story",
      topic: "politics",
      link: "https://example.com/politics-story",
      publishedAt: "2026-12-11T18:10:00Z",
    }),
  ],
};

// The selector's contents come from the vocabulary module, so this also pins
// that the list did not fork.
test("the topic control offers exactly the four topics in a fixed order", () => {
  const { topics } = buildViewModel(topicSnapshot, prefs, now);

  assert.deepEqual(
    topics.map((topic) => topic.slug),
    ["business", "world", "technology", "politics"],
  );
  assert.deepEqual(
    topics.map((topic) => topic.label),
    ["Business", "World", "Technology", "Politics"],
  );
});

// Exactly one pill is pressed, always — never zero, never two.
test("exactly one topic is active and business is the default", () => {
  const { topics } = buildViewModel(topicSnapshot, { watchlist: [] }, now);
  const active = topics.filter((topic) => topic.active);

  assert.equal(active.length, 1);
  assert.equal(active[0].slug, "business");
});

// Selecting a Topic moves the pressed state and the list together.
test("the selected topic is the only active one and filters the headline list", () => {
  const { topics, headlines } = buildViewModel(topicSnapshot, { ...prefs, topic: "world" }, now);

  assert.deepEqual(topics.filter((topic) => topic.active).map((topic) => topic.slug), ["world"]);
  assert.deepEqual(headlines.map((headline) => headline.fullTitle), ["World story"]);
});

// A stored value from an older version must not blank the panel: the selector
// falls back even for an object the store did not heal.
test("an unknown stored topic falls back to business in the selector and the list", () => {
  // Rendering-time fallback only; healing the stored value belongs to #10.
  const { topics, headlines } = buildViewModel(topicSnapshot, { ...prefs, topic: "sports" }, now);

  assert.deepEqual(topics.filter((topic) => topic.active).map((topic) => topic.slug), ["business"]);
  assert.deepEqual(headlines.map((headline) => headline.fullTitle), ["Business story"]);
});

// A Topic change redraws the news panel only; the quote rows must be identical.
test("changing topic leaves the quote rows untouched", () => {
  const business = buildViewModel(snapshot, { ...prefs, topic: "business" }, now);
  const world = buildViewModel(snapshot, { ...prefs, topic: "world" }, now);

  assert.deepEqual(world.quotes, business.quotes);
});

// --- Density toggle ------------------------------------------------------

// Density is the layout mode (GLOSSARY): comfortable by default, compact on
// request. Like the topic control it is a fixed option list; unlike topic it
// changes both panels, so its per-row media decision lives in the view model.

// Same fixed-list contract as the Topic pills.
test("the density control offers comfortable and compact, comfortable first", () => {
  const { density, densities } = buildViewModel(newsSnapshot, prefs, now);

  assert.equal(density, "comfortable");
  assert.deepEqual(
    densities.map((entry) => entry.slug),
    ["comfortable", "compact"],
  );
  assert.deepEqual(
    densities.map((entry) => entry.label),
    ["Comfortable", "Compact"],
  );
});

// The pressed state follows the stored value, with comfortable as the default.
test("comfortable is active by default and compact when selected", () => {
  const byDefault = buildViewModel(newsSnapshot, { watchlist: [] }, now);
  assert.deepEqual(byDefault.densities.filter((entry) => entry.active).map((entry) => entry.slug), [
    "comfortable",
  ]);

  const compact = buildViewModel(newsSnapshot, { ...prefs, density: "compact" }, now);
  assert.deepEqual(compact.densities.filter((entry) => entry.active).map((entry) => entry.slug), [
    "compact",
  ]);
});

// A made-up mode name must not hide the control.
test("an unknown stored density falls back to comfortable in the selector", () => {
  // Rendering-time fallback only; healing the stored value belongs to #10.
  const { density, densities } = buildViewModel(newsSnapshot, { ...prefs, density: "roomy" }, now);

  assert.equal(density, "comfortable");
  assert.deepEqual(densities.filter((entry) => entry.active).map((entry) => entry.slug), [
    "comfortable",
  ]);
});

// Compact hides media, not rows: the same headlines stay in the same order.
test("compact hides the news media column and comfortable shows it", () => {
  const comfortable = buildViewModel(newsSnapshot, { ...prefs }, now);
  const compact = buildViewModel(newsSnapshot, { ...prefs, density: "compact" }, now);

  // Hiding media, not rows: the same headlines stay in the same order.
  assert.deepEqual(
    compact.headlines.map((headline) => headline.fullTitle),
    comfortable.headlines.map((headline) => headline.fullTitle),
  );
  assert.ok(compact.headlines.every((headline) => headline.showMedia === false));
  assert.ok(comfortable.headlines.every((headline) => headline.showMedia === true));
});

// In comfortable the media column is always reserved, image or not, so rows
// stay aligned down the panel.
test("in comfortable an image-less headline still reserves the media slot", () => {
  const { headlines } = buildViewModel(newsSnapshot, prefs, now);
  const noPicture = headlines.find((headline) => headline.link === "https://example.com/no-picture");

  assert.equal(noPicture.showMedia, true);
  assert.equal(noPicture.hasImage, false);
});

// The one field Density may change is showMedia; everything else must compare
// equal, which is what keeps the toggle from quietly re-rendering content.
test("density changes layout only: quote rows and headline text are untouched", () => {
  const comfortable = buildViewModel(topicSnapshot, { ...prefs }, now);
  const compact = buildViewModel(topicSnapshot, { ...prefs, density: "compact" }, now);

  assert.deepEqual(compact.quotes, comfortable.quotes);
  assert.deepEqual(
    compact.headlines.map(({ showMedia, ...rest }) => rest),
    comfortable.headlines.map(({ showMedia, ...rest }) => rest),
  );
});

// Runs against the real checked-in snapshot rather than a literal, so a change
// in the refresh job's output shape fails here too.
test("the checked-in snapshot filters to business and orders newest first", () => {
  // The fixture is real captured data (BBC + Sky, Guardian 403s), so this also
  // catches topic casing or date-format drift that a literal would miss.
  const fixture = JSON.parse(readFileSync(new URL("../data/snapshot.json", import.meta.url), "utf8"));
  const { headlines } = buildViewModel(fixture, { ...prefs, watchlist: [] }, new Date(fixture.fetchedAt));
  const business = fixture.headlines.filter((headline) => headline.topic === "business");
  const expected = [...business]
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .map((headline) => headline.title);

  assert.ok(business.length > 0, "the checked-in snapshot still has business headlines");
  assert.deepEqual(headlines.map((headline) => headline.fullTitle), expected);
  assert.ok(
    headlines.every((headline) => headline.outlet && headline.timeLabel && typeof headline.hasImage === "boolean"),
  );
});
