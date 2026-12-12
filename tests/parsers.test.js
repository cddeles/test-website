// parsers.test.js — the tests for scripts/parsers.js.
//
// WHAT IT DEFENDS: every fixture under tests/fixtures/ is a real captured
// document (a feed body, a provider payload). A publisher changing its markup or
// a provider changing its JSON shape therefore turns into a red test instead of a
// silently empty panel — the "a broken parser is a red test" requirement.
//
// HOW TO READ ONE: a fixture goes in, a plain object comes out. The parsers are
// pure, so there is no setup and no teardown, and the assertions read the same
// shape the rest of the app consumes.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseFeed, parseQuote, parseSnapshot } from "../scripts/parsers.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

// The happy path: every field the snapshot contract requires, from a real feed.
test("a BBC feed yields headlines with title, link, outlet, topic, image and an ISO time", () => {
  const result = parseFeed(fixture("bbc-business.xml"), { outlet: "BBC", topic: "business" });

  assert.equal(result.ok, true);
  const [first] = result.headlines;
  assert.equal(first.title, "UK economy stalls in October but overall growth robust");
  assert.equal(first.outlet, "BBC");
  assert.equal(first.topic, "business");
  assert.equal(first.link, "https://www.bbc.co.uk/news/articles/c34gnyrvexzpo?at_medium=RSS&at_campaign=rss");
  assert.equal(
    first.imageUrl,
    "https://ichef.bbci.co.uk/ace/standard/240/cpsprodpb/56f5/live/e70b9530-f554-11f1-a177-cdd300155b36.jpg",
  );
  assert.equal(first.publishedAt, "2026-12-11T10:07:51Z");
});

// Guardian offers each image at multiple widths and the parser must pick the
// widest regardless of element order in the feed.
test("a Guardian feed takes the widest media:content image per item", () => {
  const result = parseFeed(fixture("guardian-business.xml"), { outlet: "Guardian", topic: "business" });

  assert.equal(result.ok, true);
  assert.ok(result.headlines.length > 0);
  for (const headline of result.headlines) {
    assert.match(headline.imageUrl, /^https:\/\/i\.guim\.co\.uk\//);
    assert.ok(!headline.imageUrl.includes("&amp;"), "entities in the image URL are decoded");
    assert.equal(headline.outlet, "Guardian");
  }

  const orderedXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
    <item><title>Widths</title><link>https://example.com/w</link><pubDate>Fri, 11 Dec 2026 10:00:00 GMT</pubDate>
      <media:content url="https://i.guim.co.uk/140.jpg" width="140"/>
      <media:content url="https://i.guim.co.uk/700.jpg" width="700"/>
      <media:content url="https://i.guim.co.uk/460.jpg" width="460"/>
    </item>
  </channel></rss>`;
  const ordered = parseFeed(orderedXml, { outlet: "Guardian", topic: "business" });
  assert.equal(ordered.ok, true);
  assert.equal(ordered.headlines[0].imageUrl, "https://i.guim.co.uk/700.jpg");
});

// Sky encodes apostrophes as &apos; and quotes as &quot;. Undecoded, the panel
// prints `&apos;` where a quote mark belongs.
test("a Sky feed decodes entities in titles and keeps its thumbnail", () => {
  const result = parseFeed(fixture("sky-world.xml"), { outlet: "Sky News", topic: "world" });

  assert.equal(result.ok, true);
  const withEntity = result.headlines.find((h) => h.title.includes("Andy Burnham"));
  assert.equal(
    withEntity.title,
    "Passport hack has 'implications for British security', Andy Burnham says",
  );
  assert.match(withEntity.imageUrl, /^https:\/\/e3\.365dm\.com\//);
  assert.equal(withEntity.topic, "world");
});

// Valid numeric entities decode, while out-of-range code points (> 0x10FFFF)
// are left untouched rather than throwing a RangeError.
test("numeric entities decode within Unicode range and out-of-range references do not throw", () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
    <item>
      <title>It&#8217;s &#x2019;ok&#x2019; &#1114112; &#x110000;</title>
      <link>https://example.com/n</link>
      <pubDate>Fri, 11 Dec 2026 10:00:00 GMT</pubDate>
      <media:thumbnail url="https://example.com/n.jpg"/>
    </item>
  </channel></rss>`;

  const result = parseFeed(xml, { outlet: "Example", topic: "world" });

  assert.equal(result.ok, true);
  assert.equal(result.headlines[0].title, "It\u2019s \u2019ok\u2019 &#1114112; &#x110000;");
});

// The parser is stricter than the snapshot schema here: every configured feed
// carries images, so an image-less item is a change worth noticing.
test("an item with no image is omitted rather than published without one", () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
    <item><title>No picture</title><link>https://example.com/a</link><pubDate>Fri, 11 Dec 2026 10:00:00 GMT</pubDate></item>
    <item><title>Picture</title><link>https://example.com/b</link><pubDate>Fri, 11 Dec 2026 11:00:00 GMT</pubDate>
      <media:thumbnail url="https://example.com/b.jpg"/></item>
  </channel></rss>`;

  const result = parseFeed(xml, { outlet: "Example", topic: "world" });

  assert.equal(result.ok, true);
  assert.deepEqual(result.headlines.map((h) => h.title), ["Picture"]);
  assert.equal(result.skipped, 1);
});

// The dangerous failure: a partial download must be rejected whole. Half a
// feed published as though it were the whole thing is worse than no news.
test("a truncated feed document is invalid, not a crash", () => {
  const full = fixture("bbc-world.xml");
  const truncated = full.slice(0, Math.floor(full.length / 2));

  const result = parseFeed(truncated, { outlet: "BBC", topic: "world" });

  assert.equal(result.ok, false);
  assert.match(result.error, /truncated|unterminated/i);
});

const checkedIn = () => fixture("../../data/snapshot.json");

// The offline fallback is committed data, so it has to satisfy the same
// contract the network copy does.
test("the checked-in fallback snapshot parses", () => {
  const result = parseSnapshot(checkedIn());

  assert.equal(result.ok, true);
  assert.equal(result.snapshot.quotes.length, 5);
  assert.ok(result.snapshot.headlines.length > 0);
  assert.match(result.snapshot.fetchedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

// A half-written file is the failure the atomic write exists to prevent; the
// validator still has to survive it, because the page reads it too.
test("truncated JSON is invalid, not a crash", () => {
  const result = parseSnapshot(checkedIn().slice(0, 200));

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /JSON/i);
});

// Everything freshness-related hangs off fetchedAt, so its absence is fatal.
test("a snapshot missing fetchedAt is invalid", () => {
  const snapshot = JSON.parse(checkedIn());
  delete snapshot.fetchedAt;

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("fetchedAt")));
});

// The schema is looser than the feed parser: absence becomes "", which the
// renderer turns into a placeholder.
test("a headline with no image is a valid snapshot with an empty imageUrl", () => {
  // #6 decision: story 15's placeholder wins, so an image-less headline is
  // published with "" rather than rejecting the whole snapshot.
  const snapshot = JSON.parse(checkedIn());
  delete snapshot.headlines[0].imageUrl;

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, true);
  assert.equal(result.snapshot.headlines[0].imageUrl, "");
});

// The normalisation must not become a hole: only absence is forgiven.
test("an empty imageUrl is valid, but a non-string one is not", () => {
  const empty = JSON.parse(checkedIn());
  empty.headlines[0].imageUrl = "";
  assert.equal(parseSnapshot(JSON.stringify(empty)).ok, true);

  const wrongType = JSON.parse(checkedIn());
  wrongType.headlines[0].imageUrl = 42;
  const result = parseSnapshot(JSON.stringify(wrongType));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("imageUrl")));
});

// Both non-number strings and non-finite numbers (NaN, Infinity) are rejected
// by the finite-number guard.
test("a quote without a numeric price is invalid", () => {
  const snapshot = JSON.parse(checkedIn());
  snapshot.quotes[2].price = "49148.59";

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("price")));

  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const obj = JSON.parse(checkedIn());
    obj.quotes[2].price = bad;
    const nonFinite = parseSnapshot(obj);
    assert.equal(nonFinite.ok, false);
    assert.ok(nonFinite.errors.some((e) => e.includes("price")));
  }
});

// The array checks exist because the validators iterate; a guard here is what
// stops a bad document from throwing inside the loader.
test("headlines that are not an array are invalid", () => {
  const snapshot = JSON.parse(checkedIn());
  snapshot.headlines = {};

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, false);
});

// Provider shapes, one test each. All three produce the same Quote shape, which
// is what lets parseQuote try them in a ?? chain.
test("a Yahoo chart response becomes a quote", () => {
  const result = parseQuote(fixture("yahoo-gspc.json"), "^GSPC");

  assert.equal(result.ok, true);
  assert.deepEqual(result.quote, {
    symbol: "^GSPC",
    price: 7092.37,
    previousClose: 7046.57,
    currency: "USD",
  });
});

// CNBC sends the day's change, not a previous close, so the close is derived
// as price minus change.
test("a CNBC response becomes a quote with a derived previous close", () => {
  const result = parseQuote(fixture("cnbc-quotes.json"), "^GSPC");

  assert.equal(result.ok, true);
  assert.deepEqual(result.quote, {
    symbol: "^GSPC",
    price: 7092.09,
    previousClose: 7046.57,
    currency: "USD",
  });
});

// CoinGecko sends a 24h percentage, so the close is back-solved from it — the
// one place a wrong formula would produce a plausible-looking wrong number.
test("a CoinGecko response becomes a crypto quote", () => {
  const result = parseQuote(fixture("coingecko-btc.json"), "BTC-USD");

  assert.equal(result.ok, true);
  assert.equal(result.quote.symbol, "BTC-USD");
  assert.equal(result.quote.price, 46827);
  assert.equal(result.quote.currency, "USD");
  assert.ok(Math.abs(result.quote.previousClose - 47486.55) < 0.01);
});

// An unrecognised payload is a failure with a message, not a thrown TypeError
// in the middle of a run.
test("a quote payload that does not match any known shape is invalid, not a crash", () => {
  assert.equal(parseQuote("<!DOCTYPE html><html>403</html>", "^GSPC").ok, false);
  assert.equal(parseQuote('{"chart":{"result":[],"error":null}}', "^GSPC").ok, false);
});
