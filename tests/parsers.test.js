import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseFeed, parseQuote, parseSnapshot } from "../scripts/parsers.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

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

test("a Guardian feed takes the widest media:content image per item", () => {
  const result = parseFeed(fixture("guardian-business.xml"), { outlet: "Guardian", topic: "business" });

  assert.equal(result.ok, true);
  assert.ok(result.headlines.length > 0);
  for (const headline of result.headlines) {
    assert.match(headline.imageUrl, /^https:\/\/i\.guim\.co\.uk\//);
    assert.ok(!headline.imageUrl.includes("&amp;"), "entities in the image URL are decoded");
    assert.equal(headline.outlet, "Guardian");
  }
});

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

test("a truncated feed document is invalid, not a crash", () => {
  const full = fixture("bbc-world.xml");
  const truncated = full.slice(0, Math.floor(full.length / 2));

  const result = parseFeed(truncated, { outlet: "BBC", topic: "world" });

  assert.equal(result.ok, false);
  assert.match(result.error, /truncated|unterminated/i);
});

const checkedIn = () => fixture("../../data/snapshot.json");

test("the checked-in fallback snapshot parses", () => {
  const result = parseSnapshot(checkedIn());

  assert.equal(result.ok, true);
  assert.equal(result.snapshot.quotes.length, 5);
  assert.ok(result.snapshot.headlines.length > 0);
  assert.match(result.snapshot.fetchedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test("truncated JSON is invalid, not a crash", () => {
  const result = parseSnapshot(checkedIn().slice(0, 200));

  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /JSON/i);
});

test("a snapshot missing fetchedAt is invalid", () => {
  const snapshot = JSON.parse(checkedIn());
  delete snapshot.fetchedAt;

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("fetchedAt")));
});

test("a headline with no image is a valid snapshot with an empty imageUrl", () => {
  // #6 decision: story 15's placeholder wins, so an image-less headline is
  // published with "" rather than rejecting the whole snapshot.
  const snapshot = JSON.parse(checkedIn());
  delete snapshot.headlines[0].imageUrl;

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, true);
  assert.equal(result.snapshot.headlines[0].imageUrl, "");
});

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

test("a quote without a numeric price is invalid", () => {
  const snapshot = JSON.parse(checkedIn());
  snapshot.quotes[2].price = "49148.59";

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("price")));
});

test("headlines that are not an array are invalid", () => {
  const snapshot = JSON.parse(checkedIn());
  snapshot.headlines = {};

  const result = parseSnapshot(JSON.stringify(snapshot));

  assert.equal(result.ok, false);
});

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

test("a CoinGecko response becomes a crypto quote", () => {
  const result = parseQuote(fixture("coingecko-btc.json"), "BTC-USD");

  assert.equal(result.ok, true);
  assert.equal(result.quote.symbol, "BTC-USD");
  assert.equal(result.quote.price, 46827);
  assert.equal(result.quote.currency, "USD");
  assert.ok(Math.abs(result.quote.previousClose - 47486.55) < 0.01);
});

test("a quote payload that does not match any known shape is invalid, not a crash", () => {
  assert.equal(parseQuote("<!DOCTYPE html><html>403</html>", "^GSPC").ok, false);
  assert.equal(parseQuote('{"chart":{"result":[],"error":null}}', "^GSPC").ok, false);
});
